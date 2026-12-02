import {createGame, step, aftermath, setPathBuilder, FRUIT_ORDER} from './rules.js';
import {ANIM} from './anim_art.js';
import {createUI} from './ui.js';
import {ATK_FRAMES, UI_ART} from './ui_art.js';
import {createStore} from './save.js';
import {color, PSM, snapPalette} from './display.js';
import {finishPackJob, readPack, readPackAsync} from './pack.js';

export function startGame({bootMode, splashData, ...options} = {}) {
    if (typeof BadIcePath !== 'undefined' && !options.forceJavaScriptPaths) {
        setPathBuilder(game =>
            BadIcePath.build(
                game.w,
                game.h,
                game.wall,
                game.ice,
                game.players,
                game.path,
                game.jumpPath,
                game.seePath,
                game.p1Path,
                game.p2Path
            )
        );
        console.log('BIC_PATH_BACKEND C');
    } else {
        setPathBuilder(null);
        console.log('BIC_PATH_BACKEND JavaScript');
    }

    const mode = bootMode || Screen.getMode();

    if (!bootMode) {
        Object.assign(mode, {
            mode: Screen.NTSC,
            width: 640,
            height: 448,
            psm: PSM,
            zbuffering: false,
            double_buffering: true
        });
        Screen.setMode(mode);
        Screen.setParam(Screen.DEPTH_TEST_ENABLE, false);
    }

    const W = mode.width,
        H = mode.height;
    const sx = W / 640,
        sy = H / 448;
    const GROUND = color(246, 254, 254);
    const store = createStore(),
        data = store.data;
    const pads = [Gamepad.player(0), Gamepad.player(1)];
    let levelTextures = {},
        levelArt = () => null,
        artLevel = -1;
    const levelJobs = {};

    let prep = null,
        prepHold = 0;
    const IO = {};

    function prepareLevel(index) {
        if (prep && prep.level === index && prep.count === count) {
            return;
        }

        prep = {level: index, count, art: null, game: null, pages: {}, it: null};
        prep.it = (function* (prepared) {
            const wait = name => {
                const job = levelJobs[name];

                return job && Archive.poll(job).state === 'running';
            };

            while (wait('level' + index + '-art.bin')) {
                yield IO;
            }

            if (artLevel !== index) {
                const it = artTable(readLevel('level' + index + '-art.bin'));
                let r;

                while (!(r = it.next()).done) {
                    yield;
                }

                prepared.art = r.value;
            }

            yield;
            prepared.game = createGame(index, prepared.count, data.flavors);
            yield;

            for (let page = 0; page < 3; page++) {
                const name = 'level' + index + '-page' + page + '.bin';

                while (wait(name)) {
                    yield IO;
                }

                if (!levelJobs[name] && artLevel !== index) {
                    continue;
                }

                try {
                    prepared.pages[page] = levelImage(index, page);
                } catch (error) {}

                yield;
            }

            const atk = [
                ...new Set(
                    prepared.game.enemies
                        .filter(enemy => enemy.type >= 17 && enemy.type <= 19)
                        .map(enemy => 'atk' + enemy.type + '_R_0')
                )
            ];

            ui.prefetch(atk.map(n => 'ui-' + UI_ART[n].page + '.bin'));

            for (const n of levelUiNames(index).concat(atk)) {
                while (ui.pending(n)) {
                    yield IO;
                }

                ui.preload(n);
                yield;
            }
        })(prep);
    }

    function runPrep(budget) {
        if (!prep || !prep.it) {
            return;
        }

        const t0 = System.getMilliseconds();

        while (System.getMilliseconds() - t0 < budget) {
            const r = prep.it.next();

            if (r.done) {
                prep.it = null;
                break;
            }

            if (r.value === IO) {
                break;
            }
        }
    }

    function levelUiNames(index) {
        const n = ['fx_c3_0'],
            h = HINTS[index + 1];

        if (h === 'help') {
            n.push('pop_hpage1');
        } else if (h) {
            n.push('pop_' + h);
        }

        return n;
    }

    function levelUiPages(index) {
        return levelUiNames(index)
            .map(n => UI_ART[n] && 'ui-' + UI_ART[n].page + '.bin')
            .filter(Boolean);
    }

    function prefetchLevel(index) {
        if (artLevel === index) {
            return;
        }

        for (const name of [
            'level' + index + '-art.bin',
            'level' + index + '-page0.bin',
            'level' + index + '-page1.bin',
            'level' + index + '-page2.bin'
        ]) {
            if (!levelJobs[name]) {
                try {
                    levelJobs[name] = readPackAsync('levels', name);
                } catch (error) {}
            }
        }
    }

    function readLevel(name) {
        const job = levelJobs[name];

        if (job) {
            delete levelJobs[name];

            try {
                return finishPackJob(job);
            } catch (error) {}
        }

        return readPack('levels', name);
    }

    function* artTable(buf) {
        const head = new Uint32Array(buf, 0, 2),
            count = head[0],
            nameBytes = head[1];
        const bytes = new Uint8Array(buf, 8, nameBytes);
        let names = '';

        for (let offset = 0; offset < nameBytes; offset += 4096) {
            names += String.fromCharCode(...bytes.subarray(offset, Math.min(nameBytes, offset + 4096)));
            yield;
        }

        names = names.replace(/\0+$/, '').split('\n');
        yield;
        const v = new Int16Array(buf, 8 + nameBytes, count * 8);

        const slot = new Map(),
            entries = [];

        for (let i = 0; i < count; i++) {
            slot.set(names[i], i);

            if ((i & 127) === 127) {
                yield;
            }
        }

        return n => {
            const i = slot.get(n);

            if (i === undefined) {
                return undefined;
            }

            let e = entries[i];

            if (!e) {
                const o = i * 8,
                    f = v[o + 7];

                e = entries[i] = {
                    page: v[o],
                    x: v[o + 1],
                    y: v[o + 2],
                    w: v[o + 3],
                    h: v[o + 4],
                    ox: v[o + 5] / 2,
                    oy: v[o + 6] / 2,
                    scale: f & 15,
                    flip: f & 16 ? 1 : 0
                };
            }

            return e;
        };
    }

    function loadLevelArt(index) {
        if (artLevel === index) {
            return;
        }

        if (prep && prep.level === index && prep.art) {
            levelArt = prep.art;
            artLevel = index;

            return;
        }

        for (const name in levelJobs) {
            if (!name.startsWith('level' + index + '-')) {
                delete levelJobs[name];
            }
        }

        const it = artTable(readLevel('level' + index + '-art.bin'));
        let r;

        while (!(r = it.next()).done) {}

        levelArt = r.value;
        artLevel = index;
    }

    function texture(page) {
        const cache = levelTextures;

        if (cache[page]) {
            return cache[page];
        }

        return (cache[page] = levelImage(level, page));
    }

    function levelImage(index, page) {
        const buffer = readLevel('level' + index + '-page' + page + '.bin');
        const size = new Uint16Array(buffer.slice(0, 4));
        const img = new Image();

        img.bpp = 8;
        img.texWidth = size[0];
        img.texHeight = size[1];
        img.palette = snapPalette(buffer.slice(4, 1028));
        img.pixels = buffer.slice(1028);
        img.startx = 0;
        img.starty = 0;
        img.endx = size[0];
        img.endy = size[1];

        return img;
    }

    let batching = false,
        recording = false,
        batchPage = -1,
        batchCount = 0;
    const batch = new Float32Array(16 * 1024),
        batchColor = new Uint32Array(batch.buffer);
    let segments = null;

    function flushSprites() {
        if (batchCount) {
            if (recording) {
                segments.push({buffer: batch.slice(0, batchCount * 16), count: batchCount, page: batchPage});
            } else {
                texture(batchPage).drawList(batch, batchCount);
            }

            batchCount = 0;
        }

        batchPage = -1;
    }

    function sprite(name, x, y, scale = 1, alpha = 128) {
        const a = levelArt(name);

        if (!a) {
            return false;
        }

        return spriteArt(a, x, y, scale, alpha);
    }

    function spriteArt(a, x, y, scale = 1, alpha = 128) {
        const page = a.page || 0;
        const factor = scale * (a.scale || 1);

        if (batching || a.flip) {
            const px = (x + (a.ox || 0) * factor) * sx,
                py = (y + (a.oy || 0) * factor) * sy;
            const pw = a.w * factor * sx,
                ph = a.h * factor * sy;

            if (!recording && (px + pw < 0 || px > W * sx || py + ph < 0 || py > H * sy)) {
                return true;
            }

            if (batchPage !== page || batchCount >= 1024) {
                flushSprites();
            }

            batchPage = page;
            const o = batchCount++ * 16;

            batch[o] = px;
            batch[o + 1] = py;
            batch[o + 2] = pw;
            batch[o + 3] = ph;
            batch[o + 4] = a.flip ? a.x + a.w : a.x;
            batch[o + 5] = a.y;
            batch[o + 6] = a.flip ? a.x : a.x + a.w;
            batch[o + 7] = a.y + a.h;
            batchColor[o + 8] = 128;
            batchColor[o + 9] = 128;
            batchColor[o + 10] = 128;
            batchColor[o + 11] = alpha;

            if (!batching) {
                flushSprites();
            }

            return true;
        }

        const img = texture(page);

        img.startx = a.x;
        img.starty = a.y;
        img.endx = a.x + a.w;
        img.endy = a.y + a.h;
        img.draw((x + (a.ox || 0) * factor) * sx, (y + (a.oy || 0) * factor) * sy, {
            width: a.w * factor * sx,
            height: a.h * factor * sy,
            color: color(128, 128, 128, alpha)
        });

        return true;
    }

    const sfx = {},
        music = {};
    let currentMusic = '',
        musicRequested = '',
        musicDelay = 0;

    function sound(name) {
        if (!data.sfx) {
            return;
        }

        try {
            if (!sfx[name]) {
                sfx[name] = new Sound.Sfx('assets/audio/' + name + '.adp');
            }

            return sfx[name].play();
        } catch (error) {}
    }

    const SFX_EVENT = {
        fruit: 'pick_up_fruit',
        ice: 'ice_wall',
        break: 'ice_wall_destroy',
        hurt: 'ice_cream_hurt',
        win: 'endlevel',
        enemyBreak: 'ice_wall_destroy',
        cherry: 'cherry_transport',
        melt: 'flametile',
        pineapple: 'pineapple',
        changeFlower: 'change_flower',
        logHit: 'log_roll_hit',
        directional: 'directional_tile',
        kick: 'icecream_kick',
        duck: 'duck',
        squidElectric: 'squid_electric',
        squidPound: 'squid_ground_pound',
        squidSlap: 'squid_slap'
    };

    function requestMusic(name) {
        if (musicRequested !== name) {
            musicRequested = name;
            musicDelay = 4;
        }
    }

    function audioUpdate() {
        Sound.process();

        if (musicDelay > 0) {
            musicDelay--;

            return;
        }

        const target = data.music ? musicRequested : '';

        if (target === currentMusic) {
            return;
        }

        try {
            if (music[currentMusic]) {
                music[currentMusic].stop();
                music[currentMusic].free();
                delete music[currentMusic];
            }

            currentMusic = target;

            if (target) {
                if (!music[target]) {
                    music[target] = new Sound.Stream('assets/audio/' + target + '.wav');
                    music[target].loop = target === 'menu' || target === 'game';
                }

                music[target].play();
            }
        } catch (error) {
            console.log('BIC_AUDIO ' + String(error));
        }
    }

    for (const name of [
        'pick_up_fruit',
        'ice_wall',
        'ice_wall_destroy',
        'ice_cream_hurt',
        'change_flower',
        'endlevel',
        'cherry_transport',
        'flametile',
        'pineapple',
        'select',
        'icecream_kick',
        'directional_tile',
        'log_roll_hit',
        'duck',
        'squid_electric',
        'squid_ground_pound',
        'squid_slap',
        'menupopup',
        'transition',
        'nitrome'
    ]) {
        try {
            sfx[name] = new Sound.Sfx('assets/audio/' + name + '.adp');
        } catch (error) {
            console.log('BIC_AUDIO ' + name + ' ' + String(error));
        }
    }

    Sound.setVolume(100);
    let readyScreen = '',
        screen = 'menu',
        cursor = 0,
        level = Math.min(39, data.unlocked - 1),
        count = 1;
    let game = null,
        tick = 0,
        lastConnection = true;
    let cameraX = 0,
        cameraY = 0,
        perfFrames = 0,
        perfTotal = 0,
        perfMax = 0;
    const inputs = [
        {dx: 0, dy: 0, fire: false},
        {dx: 0, dy: 0, fire: false}
    ];
    const flavorOrder = [1, 0, 2];
    const ui = createUI(W, H, splashData);
    let popClose = null,
        resTicker = 0,
        wins = [0, 0];
    let animClock = 0,
        popAge = 0,
        popKey = '',
        splashT = 0,
        menuPos = [1, 1],
        locked = [false, false],
        helpPage = 0,
        levelCursor = 0,
        popup = '',
        popupPage = 0,
        banner = 0,
        hintShown = false,
        resultWait = 0,
        totalScore = 0,
        indicators = [],
        popHelpTick = 0;
    const FRUIT_LEN = {3: 16, 4: 16, 5: 16, 6: 16, 7: 16, 8: 22, 9: 22, 10: 12, 11: 22};
    let dyn = {arrows: [], smokes: []};

    function idle(base, len, S) {
        S = S || Math.min(len, 16);
        const k = Math.floor(((tick % len) * S) / len),
            n = base + '_' + k;

        return levelArt(n) ? n : base;
    }

    function buildDyn() {
        dyn = {arrows: [], smokes: []};

        for (let i = 0; i < game.arrows.length; i++) {
            if (game.arrows[i]) {
                dyn.arrows.push({x: i % game.w, y: Math.floor(i / game.w), d: game.arrows[i]});
            }
        }

        for (let i = 0; i < game.tiles.length; i++) {
            const t = game.tiles[i];

            if (t === 58 || t === 93 || t === 94) {
                dyn.smokes.push({t, x: i % game.w, y: Math.floor(i / game.w)});
            }
        }
    }

    let fxList = [];
    const FX_TICKS = {c: 2, a: 3, flash: 2, stomp: 2, shine: 3, f1: 7, f2: 8},
        FX_LEN = {c: 8, a: 7, flash: 7, stomp: 8, shine: 10, f1: 8, f2: 7};

    function fxSpawn(list) {
        for (const f of list) {
            fxList.push({n: f.n, t: f.t, x: f.x, y: f.y, age: 0});
        }
    }

    function fxAmbient() {
        if (game.frame % 10 === 0) {
            for (const enemy of game.enemies) {
                if (enemy.flying) {
                    fxList.push({
                        n: Math.random() < 0.5 ? 'f1' : 'f2',
                        owner: enemy,
                        x: enemy.x,
                        y: enemy.y - (enemy.flight || 0) / 36 + (Math.random() * 50 - 25) / 36,
                        age: 0
                    });
                }
            }
        }

        if (game.frame > 0 && game.frame % 1000 === 0) {
            const t = [];

            for (let i = 0; i < game.ice.length; i++) {
                if (game.ice[i] && !game.iceAction[i]) {
                    t.push(i);
                }
            }

            if (t.length) {
                const i = t[(Math.random() * t.length) | 0];

                fxList.push({n: 'shine', x: i % game.w, y: Math.floor(i / game.w), age: 0});
                console.log(
                    'BIC_SHINE ' + JSON.stringify({x: i % game.w, y: Math.floor(i / game.w), frame: game.frame})
                );
            }
        }
    }

    const HINTS = {1: 'help', 8: 'hint1', 15: 'hint2', 13: 'hint3', 17: 'hint4'};
    let helpTick = 0,
        titleStart = 0,
        menuOpenTick = -Infinity,
        hoverTick = 0,
        flavorTick = [0, 0],
        lockTick = [0, 0];

    const SCREEN_FILES = {
        menu: ['screen-menu.bin', 'menu-cone.bin'],
        select: ['screen-select.bin', 'select-one.bin', 'select-two.bin'],
        levels: ['screen-levels.bin'],
        help: ['screen-help1.bin', 'help-1.bin'],
        credits: ['screen-credits.bin'],
        title: ['screen-title.bin', 'screen-title-shine.bin'],
        ending: ['screen-congrats.bin']
    };

    function go(next, select = 0, after, target = level) {
        if (
            !ui.transition.start(() => {
                showScreen(next, select);

                if (after) {
                    after();
                }
            })
        ) {
            return;
        }

        sound('transition');
        ui.prefetch(next === 'flavors' ? ['screen-flavor' + count + '.bin'] : SCREEN_FILES[next] || []);

        if (next === 'game') {
            prefetchLevel(target);
            prepareLevel(target);
            ui.prefetch(levelUiPages(target));
        }
    }

    function showScreen(next, select = 0) {
        popClose = null;

        if (next === 'splash') {
            splashT = 0;
        }

        if (next === 'menu') {
            menuOpenTick = screen === 'title' ? tick : -Infinity;
            hoverTick = tick;
        }

        if (next === 'select' || next === 'result' || next === 'pause') {
            hoverTick = tick;
        }

        if (next === 'help') {
            helpTick = tick;
        }

        if (next === 'flavors') {
            flavorTick = [tick, tick];
        }

        if (next === 'title') {
            titleStart = tick;

            if (musicRequested !== 'menu') {
                requestMusic('menu');
            }
        }

        if (next !== 'flavors' && next !== 'result' && next !== 'pause' && !popup) {
            ui.freePages('ui-pop', next === 'game' ? levelUiPages(level) : null);
        }

        if (next !== 'game' && next !== 'pause' && next !== 'result') {
            ui.freePages('ui-atk');
        }

        screen = next;
        cursor = select;
        readyScreen = '';
        console.log('BIC_UI ' + JSON.stringify({screen, cursor, level: level + 1, players: count}));
    }

    function start() {
        loadLevelArt(level);
        const ready = prep && prep.level === level && prep.count === count ? prep : null;

        prep = null;

        for (const page in levelTextures) {
            if (!ready || ready.pages[page] !== levelTextures[page]) {
                levelTextures[page].free();
            }
        }

        levelTextures = ready ? ready.pages : {};

        game = ready && ready.game ? ready.game : createGame(level, count, data.flavors);

        if (options.profile) {
            game.profilePaths = {calls: 0, totalMs: 0, maxMs: 0};
        }

        cameraX = 0;
        cameraY = 0;
        updateCamera(true);
        lastConnection = true;
        banner = 0;
        popup = '';
        popClose = null;
        popupPage = 0;
        hintShown = false;
        resultWait = 0;
        fxList = [];
        fxSpawn(game.fx);
        buildDyn();
        indicators = FRUIT_ORDER.map((t, i) => (game.fruits.some(fruit => fruit.type === t) ? i : -1)).filter(
            i => i >= 0
        );
        showScreen('game');
        requestMusic('game');
        ui.preload('fx_c3_0');

        for (const enemy of game.enemies) {
            if (enemy.type >= 17 && enemy.type <= 19) {
                ui.preload('atk' + enemy.type + '_R_0');
            }
        }

        if (HINTS[level + 1]) {
            ui.preload(HINTS[level + 1] === 'help' ? 'pop_hpage1' : 'pop_' + HINTS[level + 1]);
        }

        console.log(
            'BIC_LEVEL ' +
                JSON.stringify({
                    level: level + 1,
                    players: count,
                    w: game.w,
                    h: game.h,
                    fruits: game.fruits.length,
                    enemies: game.enemies.length
                })
        );
    }

    const VIEW_W = W / ui.K,
        CAM_X0 = ui.OX / ui.K;

    function updateCamera(snap = false) {
        const alive = game.players.filter(player => !player.dead),
            actors = alive.length ? alive : game.players;
        let x = 0,
            y = 0;

        for (const p of actors) {
            x += p.x * 36;
            y += p.y * 36;
        }

        x = VIEW_W / 2 - x / actors.length;
        y = 275 - y / actors.length;
        const tx =
            (game.w * 36 < VIEW_W ? (VIEW_W - game.w * 36) / 2 : Math.max(VIEW_W - game.w * 36, Math.min(0, x))) -
            CAM_X0;
        const ty = game.h * 36 < 550 ? (550 - game.h * 36) / 2 : Math.max(550 - game.h * 36, Math.min(0, y));

        cameraX = snap ? tx : (cameraX + tx) / 2;
        cameraY = snap ? ty : (cameraY + ty) / 2;
    }

    function pressed(k) {
        return pads[0].justPressed(k);
    }

    function confirm() {
        return pressed(Gamepad.CROSS) || pressed(Gamepad.START);
    }

    function back() {
        return pressed(Gamepad.CIRCLE);
    }

    function navigate(n) {
        const d = (pressed(Gamepad.DOWN) ? 1 : 0) - (pressed(Gamepad.UP) ? 1 : 0);

        if (d) {
            cursor = (cursor + d + n) % n;
            hoverTick = tick;
            console.log('BIC_UI ' + JSON.stringify({screen, cursor, level: level + 1, players: count}));
        }
    }

    function splashSound(name) {
        const channel = sound(name);

        console.log('BIC_SPLASH_SOUND ' + JSON.stringify({name, frame: splashT, channel}));
    }

    function splashStep() {
        splashT++;

        if (splashT === 89) {
            splashSound('ice_wall');
        }

        if (splashT === 189) {
            splashSound('nitrome');
        }
    }

    function update() {
        tick++;

        if (options.onTick) {
            options.onTick({
                tick,
                game,
                screen,
                startLevel(index, players = 1) {
                    level = index;
                    count = players;
                    start();
                },
                gotoScreen(name) {
                    showScreen(name);
                },
                setHelpPage(n) {
                    helpPage = n;
                    helpTick = tick;
                },
                transitionTo(name, after, target) {
                    go(name, 0, after, target);
                },
                get transitionFrame() {
                    return ui.transition.frame;
                },
                get popup() {
                    return popup;
                },
                setPopupPage(n) {
                    popupPage = n;
                    popHelpTick = tick;
                    ui.freePages('ui-pop');
                },
                setFlavor(i, n, lock) {
                    menuPos[i] = n;
                    flavorTick[i] = tick;
                    locked[i] = !!lock;

                    if (lock) {
                        data.flavors[i] = flavorOrder[n];
                        lockTick[i] = tick;
                    }
                },
                setCursor(c) {
                    cursor = c;
                    hoverTick = tick;
                },
                resumePopup() {
                    closePopup(
                        screen === 'pause'
                            ? () => showScreen('game')
                            : () => {
                                  popup = '';
                                  popClose = null;
                              }
                    );
                },
                get popAge() {
                    return popAge;
                },
                get totalScore() {
                    return totalScore;
                },
                setFx(list) {
                    fxList = list.map(f => ({n: f.n, t: f.t, x: f.x, y: f.y, age: f.age || 0}));
                }
            });
        }

        Gamepad.update();
        store.poll();
        audioUpdate();

        if (options.freeze && options.freeze(tick)) {
            return;
        }

        popCloseStep();

        if (ui.transition.active) {
            if (prep && prep.it && ui.transition.frame <= 25) {
                runPrep(9);

                if (ui.transition.frame === 25 && prep.it && ++prepHold < 60) {
                    if (screen === 'splash') {
                        splashStep();
                    }

                    return;
                }
            }

            prepHold = 0;
            ui.transition.update();

            if (screen === 'splash') {
                splashStep();
            }

            return;
        }

        if (pads[0].justPressed(Gamepad.L1)) {
            data.music = !data.music;
            store.save();
        }

        if (pads[0].justPressed(Gamepad.L2)) {
            data.sfx = !data.sfx;
            store.save();
        }

        if (screen === 'splash') {
            splashStep();

            if (splashT >= 256 || confirm()) {
                go('title');
            }
        } else if (screen === 'title') {
            if (confirm()) {
                sound('menupopup');
                showScreen('menu');
            }
        } else if (screen === 'menu') {
            navigate(3);

            if (confirm()) {
                if (cursor === 0) {
                    go('select');
                } else if (cursor === 1) {
                    helpPage = 0;
                    go('help');
                } else {
                    go('credits');
                }
            }
        } else if (screen === 'select') {
            const d = (pressed(Gamepad.RIGHT) ? 1 : 0) - (pressed(Gamepad.LEFT) ? 1 : 0);
            const before = cursor;

            if (d && cursor < 2) {
                cursor = 1 - cursor;
            }

            if (pressed(Gamepad.DOWN) && cursor < 2) {
                cursor = 2;
            } else if (pressed(Gamepad.UP) && cursor === 2) {
                cursor = 0;
            }

            if (cursor !== before) {
                hoverTick = tick;
            }

            if (cursor !== before) {
                console.log('BIC_UI ' + JSON.stringify({screen, cursor, level: level + 1, players: count}));
            }

            if (back()) {
                go('menu');
            } else if (confirm()) {
                if (cursor === 2) {
                    go('menu');
                } else {
                    sound('select');
                    count = cursor + 1;
                    menuPos = [flavorOrder.indexOf(data.flavors[0]), flavorOrder.indexOf(data.flavors[1])];
                    locked = [false, false];
                    go('flavors');
                }
            }
        } else if (screen === 'flavors') {
            for (let i = 0; i < count; i++) {
                const p = i === 1 && locked[0] && pads[1].connected === false ? pads[0] : pads[i];

                if (locked[i]) {
                    if (p.justPressed(Gamepad.CIRCLE)) {
                        locked[i] = false;
                        flavorTick[i] = tick;
                    }

                    continue;
                }

                const before = menuPos[i];
                const d = (p.justPressed(Gamepad.RIGHT) ? 1 : 0) - (p.justPressed(Gamepad.LEFT) ? 1 : 0);
                const other = 1 - i,
                    blocked = n => count === 2 && locked[other] && flavorOrder[n] === data.flavors[other];

                if (d) {
                    let n = (menuPos[i] + d + 3) % 3;

                    if (blocked(n)) {
                        n = (n + d + 3) % 3;
                    }

                    menuPos[i] = n;
                }

                if (blocked(menuPos[i])) {
                    menuPos[i] = (menuPos[i] + 1) % 3;
                }

                if (menuPos[i] !== before) {
                    flavorTick[i] = tick;
                }

                if (p.justPressed(Gamepad.CROSS) || (i === 0 && p.justPressed(Gamepad.START))) {
                    data.flavors[i] = flavorOrder[menuPos[i]];
                    locked[i] = true;
                    lockTick[i] = tick;
                    sound('select');
                } else if (i === 0 && p.justPressed(Gamepad.CIRCLE)) {
                    go('select', count - 1);

                    return;
                }
            }

            if (locked.slice(0, count).every(Boolean) && tick - Math.max(...lockTick.slice(0, count)) >= 48) {
                store.save();
                totalScore = 0;
                wins = [0, 0];
                levelCursor = Math.min(level, 39);
                go('levels');
            }
        } else if (screen === 'levels') {
            const c = levelCursor;
            let n = c;

            if (c < 40) {
                if (pressed(Gamepad.RIGHT)) {
                    n = Math.min(39, c + 1);
                } else if (pressed(Gamepad.LEFT)) {
                    n = Math.max(0, c - 1);
                } else if (pressed(Gamepad.DOWN)) {
                    n = c + 5 < 40 ? c + 5 : 40;
                } else if (pressed(Gamepad.UP)) {
                    n = Math.max(0, c - 5);
                }
            } else if (pressed(Gamepad.UP)) {
                n = 37;
            }

            if (n !== c) {
                levelCursor = n;

                if (n < 40) {
                    level = n;
                }

                console.log('BIC_UI ' + JSON.stringify({screen, level: level + 1, players: count}));
            }

            if (back() || (confirm() && levelCursor === 40)) {
                go('flavors', 0, () => {
                    locked = [false, false];
                });
            } else if (confirm() && levelCursor < data.unlocked) {
                level = levelCursor;
                go('game', 0, () => {
                    totalScore = 0;
                    wins = [0, 0];
                    start();
                });
            }
        } else if (screen === 'help') {
            const d = (pressed(Gamepad.RIGHT) ? 1 : 0) - (pressed(Gamepad.LEFT) ? 1 : 0);

            const page = helpPage;

            if (d) {
                helpPage = Math.max(0, Math.min(4, helpPage + d));
            }

            if (back() || (confirm() && helpPage === 4)) {
                go('menu', 1);
            } else if (confirm()) {
                helpPage++;
            }

            if (helpPage !== page) {
                helpTick = tick;
            }
        } else if (screen === 'credits') {
            if (back() || confirm()) {
                go('menu', 2);
            }
        } else if (screen === 'pause') {
            if (popClose || popIntro()) {
                return;
            }

            navigate(2);

            if (pressed(Gamepad.START) || back() || (confirm() && cursor === 0)) {
                closePopup(() => showScreen('game'));
            } else if (confirm()) {
                closePopup();
                go('title');
                requestMusic('menu');
            }
        } else if (screen === 'result') {
            if (game.status === 'won') {
                aftermath(game, 1 / 30);
                worldTick();
                worldEvents();
            }

            if (popClose || popIntro()) {
                return;
            }

            navigate(2);

            if (confirm()) {
                closePopup();

                if (cursor === 1) {
                    go('title');
                    requestMusic('menu');
                } else if (game.status === 'won' && level < 39) {
                    go(
                        'game',
                        0,
                        () => {
                            level++;
                            start();
                        },
                        level + 1
                    );
                } else if (game.status === 'won') {
                    go('ending', 0, () => {});
                    requestMusic('win');
                } else {
                    go('game', 0, () => {
                        totalScore = 0;
                        start();
                    });
                }
            } else if (back()) {
                closePopup();
                go('levels', 0, () => {
                    levelCursor = level;
                });
                requestMusic('menu');
            }
        } else if (screen === 'ending') {
            if (confirm() || back()) {
                sound('menupopup');
                go('title');
                requestMusic('menu');
            }
        } else if (screen === 'game') {
            if (popup) {
                const turnTo = p => {
                    if (p === popupPage) {
                        return;
                    }

                    popupPage = p;
                    popHelpTick = tick;
                    ui.freePages('ui-pop');
                    ui.preload('pop_hpage' + (popupPage + 1));
                };

                if (popClose || popIntro()) {
                    return;
                }

                if (popup === 'help') {
                    const d = (pressed(Gamepad.RIGHT) ? 1 : 0) - (pressed(Gamepad.LEFT) ? 1 : 0);

                    if (d) {
                        turnTo(Math.max(0, Math.min(4, popupPage + d)));
                    }
                }

                if (confirm() || back()) {
                    closePopup(() => {
                        popup = '';
                        popClose = null;
                        ui.freePages('ui-pop');
                        ui.freePages('help-');
                    });
                }

                return;
            }

            if (pressed(Gamepad.START)) {
                showScreen('pause');

                return;
            }

            if (pressed(Gamepad.SELECT)) {
                go('game', 0, start);

                return;
            }

            let connected = true;

            for (let i = 0; i < count; i++) {
                if (pads[i].connected === false) {
                    connected = false;
                }
            }

            if (!connected && lastConnection && !options.ignoreDisconnect) {
                lastConnection = false;
                showScreen('pause');

                return;
            }

            lastConnection = connected;

            for (let i = 0; i < count; i++) {
                const p = pads[i],
                    input = inputs[i];

                input.dx = (p.pressed(Gamepad.RIGHT) ? 1 : 0) - (p.pressed(Gamepad.LEFT) ? 1 : 0);
                input.dy = (p.pressed(Gamepad.DOWN) ? 1 : 0) - (p.pressed(Gamepad.UP) ? 1 : 0);

                if (Math.abs(p.leftX) > 0.45) {
                    input.dx = p.leftX > 0 ? 1 : -1;
                }

                if (Math.abs(p.leftY) > 0.45) {
                    input.dy = p.leftY > 0 ? 1 : -1;
                }

                input.fire = p.pressed(Gamepad.CROSS) || p.pressed(Gamepad.SQUARE) || p.pressed(Gamepad.R1);

                if (options.input) {
                    options.input(i, input, tick);
                }
            }

            if (game.status === 'playing') {
                step(game, inputs, 1 / 30);
            } else {
                aftermath(game, 1 / 30);
            }

            for (let i = 0; i < count; i++) {
                const player = game.players[i];

                if (player.moveDirection) {
                    player.walking = true;
                } else if (!inputs[i].dx && !inputs[i].dy && !player.shootTimer) {
                    player.walking = false;
                }
            }

            worldTick();

            if (game.frame === 30) {
                banner = 87;
            } else if (banner > 0) {
                banner--;
            }

            if (game.frame > 20 && !hintShown) {
                hintShown = true;

                if (HINTS[level + 1]) {
                    popup = HINTS[level + 1];
                    popupPage = 0;
                    sound('menupopup');
                }
            }

            worldEvents();

            if (game.status !== 'playing') {
                if (
                    game.status === 'won' ? ++resultWait < 50 : !game.players.some(player => player.deadAge === DIE_END)
                ) {
                    return;
                }

                if (game.status === 'won') {
                    totalScore += game.score || 0;

                    if (count === 2) {
                        const k = resultKind();

                        if (k === 'win1') {
                            wins[0]++;
                        } else if (k === 'win2') {
                            wins[1]++;
                        }
                    }

                    data.unlocked = Math.max(data.unlocked, Math.min(40, level + 2));
                    data.best[level] = Math.max(
                        data.best[level],
                        game.score || game.players.reduce((s, p) => s + p.score, 0)
                    );
                    store.save();
                    requestMusic('win');
                } else {
                    if (count === 1) {
                        totalScore += game.score || 0;
                    }

                    requestMusic('lose');
                }

                showScreen('result');
                console.log(
                    'BIC_RESULT ' +
                        JSON.stringify({level: level + 1, status: game.status, score: game.score, time: game.time})
                );
            }
        }
    }

    const DIE_END = 120,
        DIE_BELOW = 83;

    function worldTick() {
        animClock++;
        updateCamera();

        for (const player of game.players) {
            if (player.dead) {
                player.deadAge = (player.deadAge || 0) + 1;
            }
        }

        fxAmbient();
        fxSpawn(game.fx);

        for (const e of fxList) {
            e.age++;
        }

        fxList = fxList.filter(e => Math.floor(e.age / FX_TICKS[e.n]) < FX_LEN[e.n]);
    }

    function worldEvents() {
        for (const event of game.events) {
            console.log(
                'BIC_EVENT ' +
                    JSON.stringify({
                        level: level + 1,
                        event,
                        frame: game.frame,
                        players: game.players.map(player => ({x: player.x, y: player.y, score: player.score}))
                    })
            );
        }

        for (const event of game.events) {
            if (SFX_EVENT[event]) {
                sound(SFX_EVENT[event]);
            }
        }
    }

    function toggles() {
        ui.blit(data.music ? 'music_on' : 'music_off', 488, 22);
        ui.blit(data.sfx ? 'fx_on' : 'fx_off', 513, 22);
    }

    function plateLabel(label, x, y, sel) {
        ui.text(label, x, y - 9, {style: sel ? 1 : 0, tracking: 1});
    }

    function popupButton(label, y, sel) {
        ui.text(label, 275, y - 9, {tracking: 1});

        if (sel) {
            ui.menuFocus(y + 1, tick - hoverTick);
        }
    }

    function drawMenu() {
        if (screen === 'splash') {
            ui.splash(splashT);
        } else if (screen === 'title') {
            const age = tick - titleStart;

            ui.screen('title', tick);
            ui.titleShine(age % 135);
            toggles();

            if (age % 20 < 10) {
                ui.text('PRESS START', 275, 476, {tracking: 1});
            }
        } else if (screen === 'menu') {
            ui.screen('menu', tick);
            toggles();
            const firstRow = 288,
                rowSpacing = 35;

            ['PLAY', 'HOW TO PLAY', 'CREDITS'].forEach((label, i) => ui.text(label, 275, firstRow + i * rowSpacing));
            ui.menuFocus(firstRow + cursor * rowSpacing + 10, tick - hoverTick);
            ui.menuFlash(tick - menuOpenTick);
        } else if (screen === 'select') {
            ui.screen('select', tick);
            ui.selectCones(cursor < 2 ? cursor : -1, tick - hoverTick);
            toggles();
            ui.text('HOW MANY SCOOPS?', 275, 46);
            ui.text('1 PLAYER', 150, 322, {style: cursor === 0 ? 1 : 0});
            ui.text('2 PLAYERS', 392, 322, {style: cursor === 1 ? 1 : 0});
            plateLabel('BACK', 275, 456, cursor === 2);
        } else if (screen === 'flavors') {
            ui.screen(count === 1 ? 'flavor1' : 'flavor2', tick);
            toggles();
            ui.text('CHOOSE YOUR FLAVOUR!', 275, 46);
            const spots =
                count === 1
                    ? [[275, 232]]
                    : [
                          [155, 218],
                          [396, 218]
                      ];

            for (let i = 0; i < count; i++) {
                const sel = locked[i],
                    flavor = ['choc', 'van', 'straw'][menuPos[i]];

                if (sel) {
                    ui.flavorAnim(flavor, 'select', spots[i][0], spots[i][1], tick - lockTick[i]);
                } else {
                    ui.flavorAnim(flavor, 'hover', spots[i][0], spots[i][1], tick - flavorTick[i]);
                }

                if (count === 2) {
                    ui.text('PLAYER ' + (i + 1), i ? 395.6 : 156.6, 326, {style: sel ? 1 : 0});
                }
            }

            plateLabel('BACK', 275, 456, false);
        } else if (screen === 'levels') {
            ui.screen('levels', tick);
            toggles();
            ui.text('LEVEL SELECT', 275, 48);

            for (let i = 0; i < 40; i++) {
                const x = 123 + (i % 5) * 76,
                    y = 98 + Math.floor(i / 5) * 46;

                if (i >= data.unlocked) {
                    ui.blit('lvl_lock', x, y);
                    continue;
                }

                if (i === levelCursor) {
                    ui.blit('lvl_over', x, y);
                }

                ui.text(String(i + 1), x, y - 9, {style: i === levelCursor ? 1 : 0, tracking: 1});
            }

            plateLabel('BACK', 275, 476, levelCursor === 40);
        } else if (screen === 'help') {
            ui.screen('help' + (helpPage + 1), tick);
            ui.helpAnim(helpPage, tick - helpTick);
            toggles();
            plateLabel(helpPage === 4 ? 'BACK' : 'NEXT', 275, 420, false);
        } else if (screen === 'credits') {
            ui.screen('credits', tick);
            toggles();
            ui.text('CREDITS', 275, 42);
            ui.text('ART|JAY D SMITH|JON ANNAL|MARKUS HEINEL', 267, 173);
            ui.text('PROGRAMMING|IGNAT ZUK|CHRIS BURT-BROWN', 267, 291);
            ui.text('MUSIC|DAVE COWEN', 267, 384);
            plateLabel('BACK', 275, 478, true);
        } else if (screen === 'ending') {
            ui.screen('congrats', tick);
            toggles();
            ui.text('CONGRATULATIONS!', 275, 26);
            ui.text('TOTAL SCORE = ' + String(totalScore).padStart(8, '0'), 275, 396, {tracking: 0});
            plateLabel('BACK', 267, 499, true);
        }
    }

    const view = {x: ui.OX, y: ui.OY, size: 550 * ui.K, scale: ui.K};

    function worldSprite(name, x, y, alpha = 128) {
        return sprite(
            name,
            view.x + (x + cameraX) * view.scale,
            view.y + (y + cameraY) * view.scale,
            view.scale,
            alpha
        );
    }

    function worldArt(a, x, y, alpha = 128) {
        if (a) {
            spriteArt(a, view.x + (x + cameraX) * view.scale, view.y + (y + cameraY) * view.scale, view.scale, alpha);
        }
    }

    const poseNames = new Map();

    function poseName(base, li, k) {
        let t = poseNames.get(base);

        if (!t) {
            poseNames.set(base, (t = []));
        }

        const l = t[li] || (t[li] = []);

        return l[k] || (l[k] = base + '~' + li + '_' + k);
    }

    function playAnim(p, base, x, y, once) {
        const layers = ANIM[base];

        if (!layers) {
            return false;
        }

        if (p._ab !== base) {
            p._ab = base;
            p._a0 = animClock;
        }

        p._at = animClock - p._a0;

        for (let li = 0; li < layers.length; li++) {
            const s = layers[li],
                k = s[once ? Math.min(p._at, s.length - 1) : p._at % s.length];

            if (k >= 0) {
                worldSprite(poseName(base, li, k), x, y);
            }
        }

        return true;
    }

    function enemyLabel(enemy, D) {
        const t = enemy.type,
            a = enemy.action;

        if (t <= 16) {
            return enemy.moveDirection ? D + 'Walk' : 'Stand';
        }

        if (t <= 19) {
            return D + 'Walk';
        }

        if (t === 20) {
            return D + (a === 'Climb' || a === 'Fly' || a === 'Fall' || a === 'Land' ? a : 'Walk');
        }

        if (t === 21) {
            return D + (a === 'StartRoll' || a === 'Roll' || a === 'EndRoll' ? a : 'Walk');
        }

        if (t === 22) {
            return a === 'TeleportOut' || a === 'TeleportIn' ? a : D + 'Walk';
        }

        const c = enemy.chasingPlayer ? enemy.chasingPlayer.flavor + 1 : 0;

        return (a === 'Popup' || a === 'Retract') && c ? a + c + D : 'Walk' + c + D;
    }

    function actor(p, enemy = false) {
        const D = ['', 'Left', 'Right', 'Up', 'Down'][p.dir || 4];
        const x = p.x * 36,
            y = p.y * 36 - (p.flight || 0);

        if (enemy) {
            if (p.type >= 17 && p.type <= 19 && p.action === 'Break') {
                return;
            }

            const base = 'enemy_' + p.type + '_' + enemyLabel(p, D);

            if (!playAnim(p, base, x, y)) {
                playAnim(p, 'enemy_' + p.type + '_' + D + 'Walk', x, y);
            }

            return;
        }

        const prefix = 'player_' + p.flavor;

        if (p.dead) {
            playAnim(p, prefix + '_Die', x, y, true);

            return;
        }

        if (game.status === 'won' && playAnim(p, prefix + '_Win', x, y)) {
            return;
        }

        if (!p.shootTimer && playAnim(p, prefix + '_' + D + (p.walking ? 'Walk' : 'Stand'), x, y)) {
            return;
        }

        if (p.shootBreak && ANIM[prefix + '_' + D + 'Break']) {
            animFrame(prefix + '_' + D + 'Break', p.shootTimer - 2, x, y);

            return;
        }

        worldSprite(
            prefix + '_' + D + (p.shootBreak ? 'Break' : 'Shoot') + '_' + Math.min(3, Math.floor(p.shootTimer / 4)),
            x,
            y
        );
    }

    let cachedGame = null,
        cachedRows = [],
        iceSnapshot = null,
        iceAnimationSnapshot = null,
        iceBorn = null;

    function iceAnim(i) {
        const act = game.iceAction[i];

        if (act) {
            return act === 1
                ? ['ice_Break', 29 - game.iceTimer[i]]
                : act === 2
                  ? ['ice_QuickBreak', 12 - game.iceTimer[i]]
                  : ['ice_Melt', 46 - game.iceTimer[i]];
        }

        const age = animClock - iceBorn[i];

        return age < 16 ? ['ice_Add', age] : age < 46 ? ['ice_Shine', age - 16] : null;
    }

    function animFrame(base, k, x, y, fallback) {
        const layers = ANIM[base];

        if (!layers) {
            if (fallback) {
                worldSprite(fallback, x, y);
            }

            return;
        }

        for (let li = 0; li < layers.length; li++) {
            const s = layers[li],
                n = s[Math.max(0, Math.min(k, s.length - 1))];

            if (n >= 0) {
                worldSprite(poseName(base, li, n), x, y);
            }
        }
    }

    function record(draw) {
        const cx = cameraX,
            cy = cameraY;

        cameraX = 0;
        cameraY = 0;

        recording = true;
        batching = true;
        batchCount = 0;
        batchPage = -1;
        segments = [];
        draw();
        flushSprites();
        const result = {segments};

        segments = null;
        recording = false;
        batching = false;
        cameraX = cx;
        cameraY = cy;

        return result;
    }

    const drawOpts = {count: 0, x: 0, y: 0};

    function cachedDraw(entry) {
        flushSprites();

        if (!entry) {
            return;
        }

        const o = drawOpts;

        o.x = cameraX * view.scale * sx;
        o.y = cameraY * view.scale * sy;

        for (const game of entry.segments) {
            o.count = game.count;
            texture(game.page).drawList(game.buffer, o);
        }
    }

    function isGround(tile) {
        return tile === 61 || tile === 62 || tile === 69 || (tile >= 70 && tile <= 91);
    }

    let cachedBelow = null,
        cachedShadows = null,
        shadowsDirty = true,
        iceRevSeen = -1;
    const animRows = [],
        actorRows = [],
        fruitRows = [],
        aboveRows = [],
        fxRows = [],
        campRows = [],
        smokeRows = [];

    function prepareScene() {
        if (cachedGame !== game) {
            cachedGame = game;
            cachedRows = [];
            iceSnapshot = new Uint8Array(game.ice.length);
            iceSnapshot.fill(255);
            iceAnimationSnapshot = new Int16Array(game.ice.length);
            iceAnimationSnapshot.fill(-1);
            iceBorn = new Int32Array(game.ice.length);
            iceBorn.fill(-1e9);
            shadowsDirty = true;
            iceRevSeen = -1;
            cachedBelow = record(() => {
                for (let y = 0; y < game.h; y++) {
                    for (let x = 0; x < game.w; x++) {
                        const tile = game.tiles[y * game.w + x];

                        if (isGround(tile)) {
                            worldSprite('tile_' + tile, x * 36, y * 36);
                        }
                    }
                }
            });

            for (let y = 0; y < game.h; y++) {
                actorRows[y] = [];
                fruitRows[y] = [];
                aboveRows[y] = [];
                fxRows[y] = [];
                campRows[y] = [];
                smokeRows[y] = [];
            }

            for (const hazard of game.hazards) {
                if (hazard.type === 28) {
                    campRows[hazard.y].push(hazard);
                }
            }

            for (const m of dyn.smokes) {
                smokeRows[m.y].push(m);
            }

            for (const hazard of game.hazards) {
                hazard._wasLit = hazard.lit;
                hazard._litAt = -1e9;
            }
        }

        for (const hazard of game.hazards) {
            if (hazard.lit && !hazard._wasLit) {
                hazard._litAt = animClock;
            }

            hazard._wasLit = hazard.lit;
        }

        const rev = game.iceRev || 0,
            full = rev !== iceRevSeen || cachedRows.length !== game.h;

        iceRevSeen = rev;

        for (let y = 0; y < game.h; y++) {
            if (!full && !animRows[y] && cachedRows[y]) {
                continue;
            }

            let dirty = !cachedRows[y] || cachedRows[y].game !== game,
                anim = 0;

            const ice = game.ice,
                action = game.iceAction;

            for (let i = y * game.w, end = i + game.w; i < end; i++) {
                const v = ice[i],
                    was = iceSnapshot[i];

                if (was !== v) {
                    if (was === 0 && v) {
                        iceBorn[i] = animClock;
                    }

                    shadowsDirty = true;
                }

                const phase = !v ? 0 : action[i] || animClock - iceBorn[i] < 46 ? 2 : 1;

                if (phase === 2) {
                    anim++;
                }

                if (was !== v || iceAnimationSnapshot[i] !== phase) {
                    dirty = true;
                    iceSnapshot[i] = v;
                    iceAnimationSnapshot[i] = phase;
                }
            }

            animRows[y] = anim;

            if (dirty) {
                cachedRows[y] = record(() => {
                    for (let x = 0; x < game.w; x++) {
                        const tile = game.tiles[y * game.w + x];

                        if (tile !== 96 && !isGround(tile)) {
                            worldSprite('tile_' + tile, x * 36, y * 36);
                        }

                        if (game.invisible[y * game.w + x]) {
                            worldSprite('object_30', x * 36, y * 36);
                        }
                    }

                    for (let x = 0; x < game.w; x++) {
                        if (iceAnimationSnapshot[y * game.w + x] === 1) {
                            worldSprite('ice', x * 36, y * 36);
                        }
                    }
                });
                cachedRows[y].game = game;
            }
        }

        if (shadowsDirty) {
            shadowsDirty = false;
            cachedShadows = record(() => {
                for (let x = 0; x < game.w; x++) {
                    for (let y = 0; y < game.h; y++) {
                        const i = y * game.w + x,
                            tile = game.tiles[i];

                        if (tile >= 34 && tile <= 95) {
                            worldSprite('tshadow_' + tile, x * 36, y * 36);
                        }

                        if (game.ice[i]) {
                            worldSprite('shadow_ice', x * 36, y * 36);
                        }
                    }
                }
            });
        }
    }

    function fxBlit(e) {
        const k = Math.floor(e.age / FX_TICKS[e.n]),
            name =
                e.n === 'flash' || e.n === 'stomp' || e.n === 'shine' || e.n === 'f1' || e.n === 'f2'
                    ? 'fx_' + e.n + '_' + k
                    : 'fx_' + e.n + e.t + '_' + k;
        const tileFx = e.n === 'flash' || e.n === 'stomp' || e.n === 'shine';
        const fy = e.n === 'f1' || e.n === 'f2' ? e.age * 2 : 0;

        ui.blit(
            name,
            (tileFx || fy || e.n === 'f1' || e.n === 'f2' ? e.x * 36 : (e.x - 0.5) * 36) + cameraX,
            e.y * 36 + cameraY + fy,
            e.n === 'f1' || e.n === 'f2' ? {alpha: e.age >= 40 ? Math.max(0, 128 - (e.age - 39) * 13) : 128} : {}
        );
    }

    function fxRun(list, kind) {
        let any = false;

        for (const e of list) {
            if (e._k === kind) {
                if (!any) {
                    flushSprites();
                    any = true;
                }

                fxBlit(e);
            }
        }

        if (any) {
            ui.flush();
        }
    }

    const fruitArt = [],
        fruitArtTick = [],
        FRUIT_BASE = [],
        arrowArt = [],
        ARROW_BASE = [null, 'object_24', 'object_25', 'object_26', 'object_27'];

    function fruitPose(t) {
        if (fruitArtTick[t] !== tick) {
            fruitArtTick[t] = tick;
            fruitArt[t] = levelArt(idle(FRUIT_BASE[t] || (FRUIT_BASE[t] = 'fruit_' + t), FRUIT_LEN[t]));
        }

        return fruitArt[t];
    }

    function drawFruit(fruit) {
        if (!(fruit.appearTimer > 0)) {
            worldArt(fruitPose(fruit.type), (fruit.x - 0.5) * 36, fruit.y * 36 - (fruit.flight || 0));
        }
    }

    function campfire(h) {
        const x = h.x * 36,
            y = h.y * 36;

        if (h.lit) {
            const age = animClock - h._litAt;

            if (age < 11 && ANIM.object_28_Lighting) {
                animFrame('object_28_Lighting', 77 + age, x, y);
            } else {
                worldSprite(idle('object_28', 12), x, y);
            }
        } else if (h.timer > 100 && !game.ice[h.y * game.w + h.x]) {
            animFrame('object_28_Lighting', h.timer - 101, x, y);
        }
    }

    function drawWalker(o) {
        if (o.enemy) {
            const e = o.ref;

            if (e.type === 20 && e._feathers && e._feathers.length) {
                fxRun(e._feathers, 4);
            }

            if (e.type >= 17 && e.type <= 19 && e.action === 'Break') {
                const frames = ATK_FRAMES[e.type],
                    fr = e.animation + 1;
                let k = 0;

                for (let i = 0; i < frames.length; i++) {
                    if (frames[i] <= fr) {
                        k = i;
                    }
                }

                flushSprites();
                ui.blit('atk' + e.type + '_' + '?LRUD'[e.dir || 4] + '_' + k, e.x * 36 + cameraX, e.y * 36 + cameraY);
                ui.flush();

                return;
            }

            actor(e, true);
        } else {
            actor(o.ref);
        }
    }

    function drawWorld() {
        Screen.clear(GROUND);
        Screen.setParam(Screen.SCISSOR_BOUNDS, {x0: 0, y0: 0, x1: Math.floor(W * sx) - 1, y1: Math.floor(H * sy) - 1});

        prepareScene();
        batching = true;
        const H_ = game.h,
            clamp = r => Math.min(H_ - 1, Math.max(0, r)),
            melted = p => p.dead && p.deadAge >= DIE_BELOW;
        const minY = Math.max(0, Math.floor(-cameraY / 36) - 3),
            maxY = Math.min(H_, Math.ceil((550 - cameraY) / 36) + 6);

        cachedDraw(cachedShadows);
        const sp = levelArt('shadow_player'),
            sf = levelArt('shadow_fruit');

        for (const enemy of game.enemies) {
            worldArt(sp, enemy.x * 36, enemy.y * 36);
        }

        for (const fruit of game.fruits) {
            if (fruit.visible && !fruit.collected) {
                worldArt(sf, (fruit.x - 0.5) * 36, fruit.y * 36);
            }
        }

        for (const player of game.players) {
            if (!player.dead) {
                worldArt(sp, player.x * 36, player.y * 36);
            }
        }

        cachedDraw(cachedBelow);

        for (let d = 1; d <= 4; d++) {
            arrowArt[d] = null;
        }

        for (const arrow of dyn.arrows) {
            worldArt(
                arrowArt[arrow.d] || (arrowArt[arrow.d] = levelArt(idle(ARROW_BASE[arrow.d], 20))),
                arrow.x * 36,
                arrow.y * 36
            );
        }

        const cb = levelArt('campfire_back'),
            fp = levelArt(idle('object_29', 12, 6));

        for (const hazard of game.hazards) {
            if (hazard.type === 28) {
                worldArt(cb, hazard.x * 36, hazard.y * 36);
            } else if (hazard.type === 29) {
                worldArt(fp, hazard.x * 36, hazard.y * 36);
            }
        }

        for (const player of game.players) {
            if (melted(player)) {
                actor(player);
            }
        }

        for (let y = 0; y < H_; y++) {
            actorRows[y].length = 0;
            fruitRows[y].length = 0;
            aboveRows[y].length = 0;
            fxRows[y].length = 0;
        }

        for (const fruit of game.fruits) {
            if (fruit.visible && !fruit.collected) {
                const r = clamp(Math.floor(fruit.y + (fruit.flight || 0) / 36));

                if (fruit.type === 11 && fruit.flying && fruit.flight >= 36) {
                    aboveRows[r].push(fruit.ro || (fruit.ro = {fruit: true, ref: fruit}));
                } else {
                    fruitRows[r].push(fruit);
                }
            }
        }

        for (const enemy of game.enemies) {
            const o = enemy.ro || (enemy.ro = {enemy: true, ref: enemy, sortY: 0});

            o.sortY = enemy.y - (enemy.flight || 0) / 36;
            (enemy.above ? aboveRows : actorRows)[clamp(enemy.tileY)].push(o);

            if (enemy._feathers) {
                enemy._feathers.length = 0;
            }
        }

        for (const player of game.players) {
            if (!melted(player)) {
                const o = player.ro || (player.ro = {ref: player, sortY: 0});

                o.sortY = player.y;
                actorRows[clamp(Math.floor(player.y))].push(o);
            }
        }

        for (const e of fxList) {
            const n = e.n;

            e._k = n === 'a' || n === 'c' ? 1 : n === 'shine' || n === 'flash' ? 2 : n === 'stomp' ? 3 : 4;

            if (e._k === 4 && e.owner && !e.owner.dead && game.enemies.indexOf(e.owner) >= 0) {
                (e.owner._feathers || (e.owner._feathers = [])).push(e);
                continue;
            }

            fxRows[clamp(Math.floor(e.y))].push(e);
        }

        for (let y = minY; y < maxY; y++) {
            const fx = fxRows[y];

            const fr = fruitRows[y];

            if (fr.length > 1) {
                fr.sort((a, b) => a.y - b.y);
            }

            for (const f of fr) {
                drawFruit(f);
            }

            if (fx.length) {
                fxRun(fx, 1);
            }

            const list = actorRows[y];

            if (list.length > 1) {
                list.sort((a, b) => a.sortY - b.sortY);
            }

            let k = 0;

            for (; k < list.length && list[k].sortY < y; k++) {
                drawWalker(list[k]);
            }

            cachedDraw(cachedRows[y]);

            if (animRows[y]) {
                for (let x = 0, i = y * game.w; x < game.w; x++, i++) {
                    if (iceAnimationSnapshot[i] === 2) {
                        const a = iceAnim(i);

                        if (a) {
                            animFrame(a[0], a[1], x * 36, y * 36, 'ice');
                        }
                    }
                }
            }

            for (const h of campRows[y]) {
                campfire(h);
            }

            for (const m of smokeRows[y]) {
                worldSprite(idle('smoke_' + m.t, 42), m.x * 36, m.y * 36);
            }

            if (fx.length) {
                fxRun(fx, 2);
                fxRun(fx, 3);
                fxRun(fx, 4);
            }

            for (; k < list.length; k++) {
                drawWalker(list[k]);
            }

            if (y > 0) {
                for (const o of aboveRows[y - 1]) {
                    if (o.fruit) {
                        drawFruit(o.ref);
                    } else {
                        drawWalker(o);
                    }
                }
            }
        }

        flushSprites();
        batching = false;
        ui.flush();
        Screen.setParam(Screen.SCISSOR_BOUNDS, {x0: 0, y0: 0, x1: W - 1, y1: H - 1});

        if (!popup && screen === 'game') {
            popKey = '';
        }

        drawHud();

        if (banner > 0 && !popup) {
            ui.text('LEVEL ' + (level + 1), 275, 262, {tracking: 2});
        }

        if (popup) {
            drawPopup(popup, []);
        }

        if (screen === 'pause') {
            const dy = popSlide('pause');

            if (dy !== null) {
                ui.shift(dy);
                ui.blit('pop_paused', 275, 275);
                ui.text('PAUSED', 275, 204);
                ui.text('PRESS START', 275, 323, {tracking: 1});
                ['RESUME', 'END GAME'].forEach((l, i) => popupButton(l, 261 + i * 27.4, cursor === i));
                ui.shift(0);
            }
        } else if (screen === 'result') {
            drawResult();
        }
    }

    function score5(v) {
        return String(Math.min(99999, v)).padStart(5, '0');
    }

    let clockAge = 0;

    function clockPaused() {
        return screen === 'pause' || popup !== '' || (screen === 'result' && game.status !== 'won');
    }

    const HUD_T = {
        p1: {style: 2, tracking: 1, align: 'left', slot: {}},
        s1: {style: 2, tracking: 2, align: 'left', slot: {}},
        p2: {style: 1, tracking: 1, align: 'left', slot: {}},
        s2: {style: 1, tracking: 2, align: 'left', slot: {}},
        min: {style: 0, tracking: 2, align: 'right', slot: {}},
        sec: {style: 0, tracking: 4, align: 'left', slot: {}}
    };
    let hudSec = -1,
        hudMin = '',
        hudSecs = '';

    function drawHud() {
        ui.blit('hud', 0, 0);
        ui.blit('hudclock_' + (Math.floor(clockAge / 2) % 16), 0, 0);

        if (!clockPaused()) {
            clockAge++;
        }

        ui.blit('hud_icon', 8.05, 2);
        ui.text('1P', 12.35, 22.35, HUD_T.p1);
        ui.text(score5(game.players[0].score), 56.05, 22.35, HUD_T.s1);

        if (count === 2) {
            ui.blit('hud_icon', 168, 2);
            ui.text('2P', 172, 22, HUD_T.p2);
            ui.text(score5(game.players[1].score), 216, 22, HUD_T.s2);
        }

        const left = Math.max(0, 121 * 25 - game.frame),
            sec = Math.floor(left / 25);

        if (sec !== hudSec) {
            hudSec = sec;
            hudMin = String(Math.floor(sec / 60));
            hudSecs = String(sec % 60).padStart(2, '0');
        }

        ui.text(hudMin, 393, 22, HUD_T.min);
        ui.text(hudSecs, 405, 22, HUD_T.sec);
        ui.blit('reset_btn', 453, 22);
        ui.blit('pause_btn', 473, 22);
        toggles();

        ui.blit('ind_panel', 0, 0);
        const n = indicators.length;
        let current = -1;

        for (let k = 0; k < n; k++) {
            const i = indicators[k],
                x = 275 + (k - (n - 1) / 2) * 40;

            if (game.phase === i) {
                current = k;
                continue;
            }

            ui.blit('ind_' + i + (game.phase > i ? '_b' : '_a'), x, 518);
        }

        if (current >= 0) {
            const x = 275 + (current - (n - 1) / 2) * 40;

            ui.blit('ind_' + indicators[current] + '_a', x, 518);
            ui.hudWindow(x, 518, tick);
        }
    }

    const POPUP_TEXT = {
        complete: 'LEVEL COMPLETE!',
        failed: 'LEVEL FAILED',
        win1: 'PLAYER 1 WINS!',
        win2: 'PLAYER 2 WINS!',
        draw: 'DRAW!'
    };

    const SLIDE_IN = [550, 479.1, 413.1, 352, 295.8, 244.45, 198, 156.45, 119.8, 88, 61.1, 39.1, 22, 9.8, 2.45, 0];
    const SLIDE_OUT = [2.8, 11.2, 25.25, 44.9, 70.15, 101, 137.5, 179.6, 227.3, 280.6, 339.55, 404.05, 474.25];

    function popSlide(key) {
        if (popKey !== key) {
            popKey = key;
            popAge = 0;

            if (key[0] === 'r') {
                resTicker = 0;
            }
        }

        if (popClose) {
            return popClose.age < SLIDE_OUT.length ? SLIDE_OUT[popClose.age] : null;
        }

        return SLIDE_IN[Math.min(popAge, SLIDE_IN.length - 1)];
    }

    function popIntro() {
        return popKey === '' || popAge < SLIDE_IN.length - 1;
    }

    function closePopup(then) {
        if (!popClose) {
            popClose = {age: 0, then: then || null};
        }
    }

    function popCloseStep() {
        if (popKey && !popClose) {
            popAge++;
        }

        if (popKey[0] === 'r' && !popIntro() && resTicker < totalScore) {
            resTicker = Math.min(totalScore, resTicker + 147);
        }

        if (!popClose || popClose.age >= SLIDE_OUT.length) {
            return;
        }

        if (++popClose.age >= SLIDE_OUT.length && popClose.then) {
            const f = popClose.then;

            popClose.then = null;
            f();
        }
    }

    function resultKind() {
        const won = game.status === 'won';

        if (count === 2 && won) {
            const player = game.players[0],
                b = game.players[1];

            return player.dead
                ? 'win2'
                : b.dead
                  ? 'win1'
                  : player.score > b.score
                    ? 'win1'
                    : b.score > player.score
                      ? 'win2'
                      : 'draw';
        }

        return won ? 'complete' : 'failed';
    }

    function drawPopup(kind, opts) {
        const dy = popSlide('h' + kind);

        if (dy === null) {
            return;
        }

        ui.shift(dy);
        drawPopupBody(kind, dy !== 0);
        ui.shift(0);
    }

    function drawPopupBody(kind, moving) {
        if (kind === 'help') {
            ui.blit('pop_hpage' + (popupPage + 1), 53, 67);

            if (moving) {
                popHelpTick = tick + 1;
            } else {
                ui.helpAnim(popupPage, tick - popHelpTick);
            }

            ui.text('HELP ' + (popupPage + 1), 275, 109, {tracking: 1});

            if (popupPage > 0) {
                ui.blit('pop_hback', 83, 387);
            }

            if (popupPage < 4) {
                ui.blit('pop_hfwd', 401, 387);
            }

            ui.text('CONTINUE', 275, 421, {tracking: 1});

            return;
        }

        ui.blit('pop_' + kind, 275, 275);
        ui.text('PRESS X TO CONTINUE', 275, 364, {tracking: 1});
    }

    const RESULT_TEXT = {style: 0, tracking: 1, align: 'left'};

    function drawPlayerImage(index, winner, x) {
        const flavor = game.players[index].flavor || 0;

        ui.blit('pop_pimg_' + (flavor + (winner ? 4 : 1)), x, 275 - 50.65);
    }

    function drawResult() {
        const kind = resultKind(),
            dy = popSlide('r' + kind);

        if (dy === null) {
            return;
        }

        ui.shift(dy);
        ui.blit('pop_' + kind, 275, 275);
        const total = String(resTicker).padStart(8, '0');

        if (kind === 'complete' || kind === 'failed') {
            ui.text(POPUP_TEXT[kind], 275, kind === 'complete' ? 164 : 160);
            ui.text(total, 268, kind === 'complete' ? 278 : 254, RESULT_TEXT);
            popupButton(
                kind === 'complete' ? (level < 39 ? 'NEXT LEVEL' : 'FINISH') : 'RETRY',
                kind === 'complete' ? 322 : 300,
                cursor === 0
            );
            popupButton('END GAME', 348, cursor === 1);
        } else {
            ui.text(POPUP_TEXT[kind], 275, 160);
            drawPlayerImage(0, kind === 'win1', 275 - 110.65);
            drawPlayerImage(1, kind === 'win2', 275 + 102.35);
            ui.text(String(wins[0]), 209, 219, {style: 0, tracking: 1});
            ui.text(String(wins[1]), 336, 219, {style: 0, tracking: 1});
            ui.text(total, 268, 276, RESULT_TEXT);
            popupButton(level < 39 ? 'NEXT LEVEL' : 'FINISH', 320, cursor === 0);
            popupButton('END GAME', 344, cursor === 1);
        }

        ui.shift(0);
    }

    function draw() {
        const inGame = game && (screen === 'game' || screen === 'pause' || screen === 'result');

        if (inGame) {
            drawWorld();
        } else {
            drawMenu();
        }

        ui.flush();
        ui.transition.draw();

        if (readyScreen !== screen) {
            readyScreen = screen;
            console.log('BIC_READY ' + JSON.stringify({screen, level: level + 1, players: count}));
        }

        const stats = Loop.getStats();

        perfFrames++;
        perfTotal += stats.cpuMs;
        perfMax = Math.max(perfMax, stats.cpuMs);

        if (perfFrames === 120) {
            console.log(
                'BIC_PERF ' +
                    JSON.stringify({
                        screen,
                        level: level + 1,
                        fps: stats.fps,
                        avgMs: perfTotal / perfFrames,
                        maxMs: perfMax,
                        paths: game && game.profilePaths,
                        vram: Screen.getMemoryStats(Screen.VRAM_USED_TOTAL)
                    })
            );
            perfFrames = 0;
            perfTotal = 0;
            perfMax = 0;
        }
    }

    showScreen(options.screen || 'splash');

    if (options.resumeTransition) {
        ui.transition.resume(options.resumeTransition);
    }

    if (options.screen === 'ending') {
        totalScore = options.totalScore || 0;
    }

    if (options.level !== undefined) {
        level = options.level;
        count = options.players || 1;
        start();
    }

    Loop.run({update, draw}, {fixedStep: 1 / 30, maxSteps: 3, maxDelta: 0.1, vsyncInterval: 2});
}
