import {UI_ART, FONT_METRICS, UI_SCALE} from './ui_art.js';
import {SPLASH_FRAMES, SPLASH_START, SPLASH_BOX} from './splash_art.js';
import {MENU_CONE} from './menu_art.js';
import {SELECT_CONES} from './select_art.js';
import {FLAVOR_ANIM} from './flavor_art.js';
import {HUD_WINDOW} from './hud_window_art.js';
import {DRIP} from './transition.js';
import {HELP_ANIM, HELP_BOX} from './help_art.js';
import {color, snapPalette} from './display.js';
import {readPack, readPackAsync} from './pack.js';

export function createUI(W, H, splashData) {
    const K = UI_SCALE,
        OX = Math.round((W - 550 * K) / 2),
        OY = Math.round((H - 550 * K) / 2);
    const cache = {};

    function splashBuffer(file) {
        if (splashData === undefined) {
            try {
                splashData = readPack('ui', 'splash.bin');
            } catch (error) {
                if (error.code !== 'NOT_FOUND') {
                    throw error;
                }

                splashData = null;
            }
        }

        if (splashData === null) {
            return readPack('ui', file);
        }

        const index = file === 'splash-bg.bin' ? 0 : Number(file.slice(7, -4)) + 1;
        const offsets = new Uint32Array(splashData, 0, SPLASH_START.length + 2);
        const bytes = new Uint8Array(splashData, offsets[index], offsets[index + 1] - offsets[index]);

        return Archive.gunzip(bytes);
    }

    const jobs = {};

    function prefetch(files) {
        for (const file of files) {
            if (cache[file] || jobs[file] || file.startsWith('splash-')) {
                continue;
            }

            try {
                jobs[file] = readPackAsync('ui', file);
            } catch (error) {
                console.log('BIC_PREFETCH ' + file + ' ' + String(error));
            }
        }
    }

    function prefetched(file) {
        const job = jobs[file];

        if (!job) {
            return undefined;
        }

        delete jobs[file];
        let status = Archive.poll(job);

        if (status.state === 'running') {
            status = Archive.wait(job);
        }

        return status.state === 'done' ? status.result : undefined;
    }

    function load(file) {
        if (cache[file]) {
            return cache[file];
        }

        const buffer = file.startsWith('splash-') ? splashBuffer(file) : prefetched(file) || readPack('ui', file);
        const size = new Uint16Array(buffer.slice(0, 4));
        const img = new Image();

        img.bpp = 8;
        img.texWidth = size[0];
        img.texHeight = size[1];
        img.palette = snapPalette(buffer.slice(4, 1028), file);
        img.pixels = buffer.slice(1028);
        img.startx = 0;
        img.starty = 0;
        img.endx = size[0];
        img.endy = size[1];

        return (cache[file] = img);
    }

    function release(except, alsoKeep) {
        for (const file in cache) {
            if (!file.startsWith('screen-') || file === except || file === alsoKeep) {
                continue;
            }

            if (except === 'screen-title.bin' && file === 'screen-title-shine.bin') {
                continue;
            }

            cache[file].free();
            delete cache[file];
        }
    }

    const NEUTRAL = color(128, 128, 128, 128);

    const batch = new Float32Array(16 * 512),
        batchColor = new Uint32Array(batch.buffer);
    let queued = 0,
        queuedFile = '';

    function flush() {
        if (queued) {
            load(queuedFile).drawList(batch, queued);
        }

        queued = 0;
        queuedFile = '';
    }

    function record(f32, u32, offset, art, px, py, pw, ph, v0, flip, alpha) {
        f32[offset] = px;
        f32[offset + 1] = py;
        f32[offset + 2] = pw;
        f32[offset + 3] = ph;
        f32[offset + 4] = flip ? art.x + art.w : art.x;
        f32[offset + 5] = v0;
        f32[offset + 6] = flip ? art.x : art.x + art.w;
        f32[offset + 7] = art.y + art.h;
        u32[offset + 8] = 128;
        u32[offset + 9] = 128;
        u32[offset + 10] = 128;
        u32[offset + 11] = alpha;
    }

    function push(file, art, px, py, pw, ph, v0, flip, alpha = 128) {
        if (queuedFile !== file || queued >= 512) {
            flush();
            queuedFile = file;
        }

        record(batch, batchColor, queued++ * 16, art, px, py, pw, ph, v0, flip, alpha);
    }

    function X(x) {
        return OX + x * K;
    }

    let shiftY = 0;

    function shift(dy) {
        shiftY = dy || 0;
    }

    function Y(y) {
        return OY + (y + shiftY) * K;
    }

    function blit(name, x, y, opts = {}) {
        const art = UI_ART[name];

        if (!art) {
            return false;
        }

        const top = opts.cropTop || 0;
        const scale = opts.scale || 1;

        push(
            'ui-' + art.page + '.bin',
            art,
            Math.round(X(x) + art.ox * scale),
            Math.round(Y(y) + art.oy * scale + top * scale),
            Math.max(1, Math.round(art.w * scale)),
            Math.max(1, Math.round((art.h - top) * scale)),
            art.y + top,
            art.flip,
            opts.alpha === undefined ? 128 : opts.alpha
        );

        return true;
    }

    const TILE = {x: 0, y: 0, w: Math.round(128 * K), h: Math.round(135 * K)};

    function bands() {
        for (let j = 0; j < 5; j++) {
            const y = Math.round(OY + j * 135 * K);

            for (const i of [-1, 4, 5]) {
                push('tile-bg.bin', TILE, Math.round(OX + i * 128 * K), y, TILE.w, TILE.h, 0);
            }
        }

        flush();
    }

    const sky = color(246, 254, 254);
    const flakeQuads = new Float32Array(20 * 128);

    function scrollBackground(tick) {
        Draw.rect(0, 0, W, H, sky);
        const half = 38 * K;
        const angle = ((tick % 80) * Math.PI) / 40;
        const column = Math.cos(angle) * half,
            s = Math.sin(angle) * half;
        const dx = X(64) - ((tick * 1.875 * K) % TILE.w);
        const dy = Y(62) + ((tick * 1.9875 * K) % TILE.h);
        const rowHeight = TILE.h / 2;
        let count = 0;

        for (let row = Math.floor((-half * 1.5 - dy) / rowHeight); dy + row * rowHeight < H + half * 1.5; row++) {
            const y = dy + row * rowHeight;
            const x0 = dx + ((row & 1) * TILE.w) / 2;

            for (let x = x0 + Math.floor((-half * 1.5 - x0) / TILE.w) * TILE.w; x < W + half * 1.5; x += TILE.w) {
                flakeQuads.set(
                    [
                        x - column + s,
                        y - s - column,
                        x + column + s,
                        y + s - column,
                        x - column - s,
                        y - s + column,
                        x + column - s,
                        y + s + column,
                        0,
                        0,
                        64,
                        0,
                        0,
                        64,
                        64,
                        64,
                        128,
                        128,
                        128,
                        128
                    ],
                    count++ * 20
                );
            }
        }

        load('tile-flake.bin').drawQuads(flakeQuads, count);
    }

    function pending(name) {
        const art = UI_ART[name],
            job = art && jobs['ui-' + art.page + '.bin'];

        return !!job && Archive.poll(job).state === 'running';
    }

    function preload(name) {
        const art = UI_ART[name];

        if (art) {
            load('ui-' + art.page + '.bin');
        }
    }

    function freePages(prefix, keep) {
        flush();

        for (const file in cache) {
            if (file.startsWith(prefix) && !(keep && keep.includes(file))) {
                cache[file].free();
                delete cache[file];
            }
        }
    }

    function screen(name, backgroundTick) {
        flush();
        splashData = undefined;
        freePages('splash-');

        if (name !== 'select') {
            freePages('select-');
        }

        if (!name.startsWith('flavor')) {
            freePages('flavor-');
        }

        if (!name.startsWith('help')) {
            freePages('help-');
        }

        release('screen-' + name + '.bin');

        if (backgroundTick !== undefined) {
            scrollBackground(backgroundTick);
        } else {
            bands();
        }

        if (name === 'bg') {
            return;
        }

        const img = load('screen-' + name + '.bin');

        img.startx = 0;
        img.starty = 0;
        img.endx = 448;
        img.endy = 448;
        img.draw(OX, OY, {width: 448, height: 448, color: NEUTRAL});
    }

    const SPLASH_POSE = new Uint8Array(SPLASH_FRAMES + 1);

    for (let f = 1, p = 0; f <= SPLASH_FRAMES; f++) {
        while (p + 1 < SPLASH_START.length && SPLASH_START[p + 1] <= f) {
            p++;
        }

        SPLASH_POSE[f] = p;
    }

    function splash(frame) {
        flush();
        const file = 'splash-' + SPLASH_POSE[Math.max(1, Math.min(SPLASH_FRAMES, frame))] + '.bin';

        for (const f in cache) {
            if (f.startsWith('splash-') && f !== 'splash-bg.bin' && f !== file) {
                cache[f].free();
                delete cache[f];
            }
        }

        const bg = load('splash-bg.bin');

        bg.draw(0, OY, {startx: 0, endx: 1, starty: 0, endy: 448, width: OX, height: 448, color: NEUTRAL});
        bg.draw(OX + 448, OY, {
            startx: 447,
            endx: 448,
            starty: 0,
            endy: 448,
            width: W - OX - 448,
            height: 448,
            color: NEUTRAL
        });
        bg.draw(OX, OY, {endx: 448, endy: 448, width: 448, height: 448, color: NEUTRAL});
        const {x, y, w, h} = SPLASH_BOX;

        load(file).draw(OX + x, OY + y, {startx: 0, endx: w, starty: 0, endy: h, width: w, height: h, color: NEUTRAL});
    }

    const shineRows = [
        {delay: 0, start: 105, speed: 7.6, top: 216, bottom: 285},
        {delay: 17, start: 10, speed: 9.4, top: 291, bottom: 361}
    ];
    const shineQuads = new Float32Array(20 * 16);

    function titleShine(frame) {
        let count = 0;

        for (const {delay, start, speed, top, bottom} of shineRows) {
            if (frame < delay) {
                continue;
            }

            const center = start + (frame - delay) * speed;

            if (center > 448 + 48) {
                continue;
            }

            for (let strip = -4; strip < 4; strip++) {
                const left = center + strip * 8;
                const right = left + 8;
                const lean = 17;

                if (right <= 0 || left - lean >= 448) {
                    continue;
                }

                const u0 = Math.max(0, Math.min(448, left));
                const u1 = Math.max(0, Math.min(448, right));
                const u2 = Math.max(0, Math.min(448, left - lean));
                const u3 = Math.max(0, Math.min(448, right - lean));
                const alpha = Math.round(117 * (1 - Math.abs(strip + 0.5) / 4));

                shineQuads.set(
                    [
                        OX + u0,
                        OY + top,
                        OX + u1,
                        OY + top,
                        OX + u2,
                        OY + bottom,
                        OX + u3,
                        OY + bottom,
                        u0,
                        top,
                        u1,
                        top,
                        u2,
                        bottom,
                        u3,
                        bottom,
                        128,
                        128,
                        128,
                        alpha
                    ],
                    count++ * 20
                );
            }
        }

        if (count) {
            load('screen-title-shine.bin').drawQuads(shineQuads, count);
        }
    }

    const STYLE = ['white', 'red', 'yellow'];

    function glyphKey(ch) {
        if (ch >= '0' && ch <= '9') {
            return 'NUMBER_' + ch;
        }

        const t = {
            '+': 'PLUS',
            '=': 'EQUALS',
            '-': 'HYPHEN',
            '.': 'STOP',
            '!': 'EXCLAMATION',
            '?': 'QUESTION',
            '"': 'DOUBLEQUOTE'
        };

        return t[ch] || ch;
    }

    function measure(str, tracking, scale) {
        let w = 0,
            first = true;

        for (const ch of str) {
            if (ch === ' ') {
                w += 8 * scale;
                continue;
            }

            const metrics = FONT_METRICS['white_' + glyphKey(ch)];

            if (!metrics) {
                continue;
            }

            if (!first) {
                w += tracking;
            }

            w += metrics.w * scale;
            first = false;
        }

        return w;
    }

    function layoutText(str, x, y, options) {
        const style = STYLE[options.style || 0],
            tracking = options.tracking === undefined ? 2 : options.tracking,
            scale = 2;
        const lines = String(str).toUpperCase().split('|'),
            spacing = options.spacing || 24,
            glyphs = [];

        lines.forEach((line, li) => {
            let cx =
                options.align === 'left'
                    ? x
                    : options.align === 'right'
                      ? x - measure(line, tracking, scale)
                      : x - measure(line, tracking, scale) / 2;
            let first = true;

            for (const ch of line) {
                if (ch === ' ') {
                    cx += 8 * scale;
                    continue;
                }

                const key = glyphKey(ch),
                    m = FONT_METRICS['white_' + key],
                    art = UI_ART['f_' + style + '_' + key];

                if (!m) {
                    continue;
                }

                if (!first) {
                    cx += tracking;
                }

                first = false;

                if (art) {
                    glyphs.push([art, Math.round(X(cx) + art.ox), Math.round(Y(y + li * spacing) + art.oy)]);
                }

                cx += m.w * scale;
            }
        });
        const runs = [];

        for (let i = 0; i < glyphs.length;) {
            const file = 'ui-' + glyphs[i][0].page + '.bin';
            let j = i;

            while (j < glyphs.length && j - i < 512 && 'ui-' + glyphs[j][0].page + '.bin' === file) {
                j++;
            }

            const data = new Float32Array((j - i) * 16),
                u32 = new Uint32Array(data.buffer);

            for (let k = i; k < j; k++) {
                const [art, px, py] = glyphs[k];

                record(data, u32, (k - i) * 16, art, px, py, art.w, art.h, art.y, 0, 128);
            }

            runs.push({file, n: j - i, data: u32});
            i = j;
        }

        return runs;
    }

    const textCache = new Map();

    function text(str, x, y, options = {}) {
        let runs;

        if (options.slot) {
            const slot = options.slot;

            if (slot.str !== str || slot.x !== x || slot.y !== y || slot.sh !== shiftY) {
                slot.str = str;
                slot.x = x;
                slot.y = y;
                slot.sh = shiftY;
                slot.runs = layoutText(str, x, y, options);
            }

            runs = slot.runs;
        } else {
            const key =
                str +
                '|' +
                x +
                '|' +
                (y + shiftY) +
                '|' +
                (options.style || 0) +
                '|' +
                options.tracking +
                '|' +
                options.align +
                '|' +
                options.spacing;

            runs = textCache.get(key);

            if (!runs) {
                if (textCache.size >= 256) {
                    textCache.clear();
                }

                textCache.set(key, (runs = layoutText(str, x, y, options)));
            }
        }

        for (let i = 0; i < runs.length; i++) {
            const run = runs[i];

            if (queuedFile !== run.file || queued + run.n > 512) {
                flush();
                queuedFile = run.file;
            }

            batchColor.set(run.data, queued * 16);
            queued += run.n;
        }
    }

    function rect(x, y, w, h, color) {
        flush();
        const x0 = Math.round(X(x)),
            y0 = Math.round(Y(y)),
            x1 = Math.round(X(x + w)),
            y1 = Math.round(Y(y + h));

        if (x1 > x0 && y1 > y0) {
            Draw.rect(x0, y0, x1 - x0, y1 - y0, color);
        }
    }

    function menuFocus(y, age) {
        flush();
        const {poses, w, h, dx, frames} = MENU_CONE;
        const pose = Math.floor(Math.max(0, age) / frames) % poses;
        const img = load('menu-cone.bin');
        const top = Math.round(Y(y) - h / 2);

        for (const sx of [275 - dx, 275 + dx]) {
            img.draw(Math.round(X(sx) - w / 2), top, {
                startx: pose * w,
                endx: (pose + 1) * w,
                starty: 0,
                endy: h,
                width: w,
                height: h,
                color: NEUTRAL
            });
        }
    }

    function selectCones(hover, age) {
        flush();

        for (const [key, column] of Object.entries(SELECT_CONES)) {
            const pose =
                hover === (key === 'one' ? 0 : 1) ? Math.floor(Math.max(0, age) / column.frames) % column.poses : 0;

            load('select-' + key + '.bin').draw(OX + column.x, OY + column.y, {
                startx: pose * column.w,
                endx: (pose + 1) * column.w,
                starty: 0,
                endy: column.h,
                width: column.w,
                height: column.h,
                color: NEUTRAL
            });
        }
    }

    function flavorAnim(flavor, state, x, y, age) {
        flush();
        const art = FLAVOR_ANIM[flavor][state];
        const other = 'flavor-' + flavor + '-' + (state === 'hover' ? 'select' : 'hover') + '.bin';

        if (cache[other]) {
            cache[other].free();
            delete cache[other];
        }

        const img = load('flavor-' + flavor + '-' + state + '.bin');
        const draw = r =>
            img.draw(Math.round(X(x) + r.dx), Math.round(Y(y) + r.dy), {
                startx: r.sx,
                endx: r.sx + r.w,
                starty: r.sy,
                endy: r.sy + r.h,
                width: r.w,
                height: r.h,
                color: NEUTRAL
            });

        draw(art.core);
        const t = Math.max(0, age),
            n = art.seq.length;
        const patch = art.patches[art.seq[state === 'hover' ? t % n : Math.min(t, n - 1)]];

        for (const tile of patch) {
            draw(tile);
        }
    }

    const helpBox = {
        x0: Math.round(X(HELP_BOX[0])),
        y0: Math.round(Y(HELP_BOX[1])),
        x1: Math.round(X(HELP_BOX[2])) - 1,
        y1: Math.round(Y(HELP_BOX[3])) - 1
    };

    function helpAnim(page, age) {
        flush();
        const file = 'help-' + (page + 1) + '.bin';

        for (const f in cache) {
            if (f.startsWith('help-') && f !== file) {
                cache[f].free();
                delete cache[f];
            }
        }

        const art = HELP_ANIM[page],
            k = Math.max(0, age) % art.frames.length,
            img = art.images;
        const bg = art.bg[k];

        if (bg) {
            const rect = img[bg[0]];

            push(
                file,
                {x: rect[0], y: rect[1], w: rect[2], h: rect[3]},
                OX + bg[1],
                OY + bg[2],
                rect[2],
                rect[3],
                rect[1]
            );
        }

        flush();
        Screen.setParam(Screen.SCISSOR_BOUNDS, helpBox);

        for (const [i, x, y, flip] of art.frames[k]) {
            const rect = img[i];

            push(
                file,
                {x: rect[0], y: rect[1], w: rect[2], h: rect[3]},
                Math.round(X(x)),
                Math.round(Y(y)),
                rect[2],
                rect[3],
                rect[1],
                flip
            );
        }

        flush();
        Screen.setParam(Screen.SCISSOR_BOUNDS, {x0: 0, y0: 0, x1: W - 1, y1: H - 1});
    }

    const hudWindowBuffers = new Map();

    function hudWindow(x, y, age) {
        const idx = HUD_WINDOW.seq[Math.max(0, age) % HUD_WINDOW.seq.length],
            key = idx * 4096 + x * 4 + y;
        let buffer = hudWindowBuffers.get(key);

        if (!buffer) {
            if (hudWindowBuffers.size > 512) {
                hudWindowBuffers.clear();
            }

            const bx = X(x),
                by = Y(y),
                list = HUD_WINDOW.core.concat(HUD_WINDOW.patches[idx]);
            const f32 = new Float32Array(list.length * 16),
                u32 = new Uint32Array(f32.buffer);

            list.forEach((r, k) =>
                record(
                    f32,
                    u32,
                    k * 16,
                    {x: r.sx, w: r.w, y: r.sy, h: r.h},
                    Math.round(bx + r.dx),
                    Math.round(by + r.dy),
                    r.w,
                    r.h,
                    r.sy,
                    false,
                    128
                )
            );
            hudWindowBuffers.set(key, (buffer = {f32, count: list.length}));
        }

        flush();
        load('hud-window.bin').drawList(buffer.f32, buffer.count);
    }

    const menuFlashFrames = [128, 128, 128, 0, 0, 128, 128, 0, 0, 128];

    function menuFlash(age) {
        const fadeAge = age - menuFlashFrames.length;

        if (fadeAge >= 15) {
            return;
        }

        const alpha = menuFlashFrames[age] ?? Math.round(128 * (1 - fadeAge / 15));

        if (alpha === 0) {
            return;
        }

        const white = color(255, 255, 255, alpha);

        rect(108, 264, 334, 5, white);
        rect(103, 269, 344, 169, white);
        rect(108, 438, 334, 5, white);
    }

    const BROWN = color(85, 59, 2);
    const trans = {k: 0, cb: null};

    function transitionStart(cb) {
        if (trans.k) {
            return false;
        }

        trans.k = 1;
        trans.cb = cb;

        return true;
    }

    function transitionResume(k) {
        trans.k = k;
        trans.cb = null;
    }

    function transitionUpdate() {
        if (!trans.k) {
            return;
        }

        trans.k++;

        if (trans.k === 26 && trans.cb) {
            const callback = trans.cb;

            trans.cb = null;
            callback();
        }

        if (trans.k > 48) {
            trans.k = 0;
        }
    }

    const dripN = DRIP.length;
    let dripTopMax = 0,
        dripBotMin = Infinity,
        dripBotMax = 0;

    for (const [t, b] of DRIP) {
        dripTopMax = Math.max(dripTopMax, t);
        dripBotMin = Math.min(dripBotMin, b + 1);
        dripBotMax = Math.max(dripBotMax, b + 1);
    }

    const dripTopRows = Math.ceil(dripTopMax / 2),
        dripBotRows = Math.ceil((dripBotMax - dripBotMin) / 2);
    let dripImage = null;

    function dripTexture() {
        if (dripImage) {
            return dripImage;
        }

        const tw = 320,
            th = dripTopRows + dripBotRows,
            pixels = new Uint8Array(tw * th),
            pal = new Uint8Array(1024);

        pal[4] = 85;
        pal[5] = 59;
        pal[6] = 2;
        pal[7] = 128;

        for (let column = 0; column < dripN; column++) {
            const top = Math.round(DRIP[column][0] / 2),
                bot = Math.round((DRIP[column][1] + 1 - dripBotMin) / 2);

            for (let r = top; r < dripTopRows; r++) {
                pixels[r * tw + column] = 1;
            }

            for (let r = 0; r < bot && r < dripBotRows; r++) {
                pixels[(dripTopRows + r) * tw + column] = 1;
            }
        }

        const img = new Image();

        img.bpp = 8;
        img.texWidth = tw;
        img.texHeight = th;
        img.palette = snapPalette(pal.buffer);
        img.pixels = pixels.buffer;
        img.startx = 0;
        img.starty = 0;
        img.endx = tw;
        img.endy = th;

        return (dripImage = img);
    }

    function transitionDraw() {
        flush();
        const k = trans.k;

        if (k < 2) {
            return;
        }

        const off = (k - 2) * 37.2 - 1160,
            img = dripTexture(),
            w = Math.round(dripN * 2 * K);
        const yTop = Math.round(Y(off)),
            yMid = Math.round(Y(off + dripTopRows * 2)),
            yBot = Math.round(Y(off + dripBotMin)),
            yEnd = Math.round(Y(off + dripBotMin + dripBotRows * 2));

        if (yTop < H && yMid > 0) {
            img.draw(OX, yTop, {
                startx: 0,
                endx: dripN,
                starty: 0,
                endy: dripTopRows,
                width: w,
                height: yMid - yTop,
                color: NEUTRAL
            });
        }

        const m0 = Math.max(0, yMid),
            m1 = Math.min(H, yBot);

        if (m1 > m0) {
            Draw.rect(0, m0, W, m1 - m0, BROWN);
        }

        if (yBot < H && yEnd > 0) {
            img.draw(OX, yBot, {
                startx: 0,
                endx: dripN,
                starty: dripTopRows,
                endy: dripTopRows + dripBotRows,
                width: w,
                height: yEnd - yBot,
                color: NEUTRAL
            });
        }

        for (const [column, x0, x1] of [
            [0, 0, OX],
            [dripN - 1, OX + 448, W]
        ]) {
            const t = Math.max(0, Math.floor(Y(DRIP[column][0] + off))),
                b = Math.min(H, Math.floor(Y(DRIP[column][1] + 1 + off)));

            if (b > t && x1 > x0) {
                Draw.rect(x0, t, x1 - x0, b - t, BROWN);
            }
        }
    }

    return {
        shift,
        blit,
        flush,
        screen,
        splash,
        titleShine,
        menuFocus,
        selectCones,
        flavorAnim,
        hudWindow,
        helpAnim,
        prefetch,
        menuFlash,
        freePages,
        preload,
        pending,
        text,
        K,
        OX,
        OY,
        transition: {
            start: transitionStart,
            resume: transitionResume,
            update: transitionUpdate,
            draw: transitionDraw,
            get active() {
                return trans.k > 0;
            },
            get frame() {
                return trans.k;
            }
        }
    };
}
