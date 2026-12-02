import {color, PSM} from './game/display.js';
import {DRIP} from './game/transition.js';
import {readPackAsync} from './game/pack.js';

const mode = Screen.getMode();

Object.assign(mode, {mode: Screen.NTSC, width: 640, height: 448, psm: PSM, zbuffering: false, double_buffering: true});
Screen.setMode(mode);
Screen.setParam(Screen.DEPTH_TEST_ENABLE, false);

const background = color(246, 254, 254);
const panel = color(246, 252, 254);
const border = color(171, 216, 229);
const idle = color(139, 195, 217);
const active = color(41, 112, 151);
const font = new Font({size: 23});

font.color = color(37, 84, 111);
font.align = Font.ALIGN_CENTER;
const loading = font.render('Loading…');
let firstFrame = true;
let splashJob;
let startupError;
let localLoading;
let gameReady;
let localShown = false;
let handedOff = false;

const BROWN = color(85, 59, 2);
const WIPE_COVERED = 26;
const UI_K = 0.814545;
const UI_OX = Math.round((mode.width - 550 * UI_K) / 2);

function loadLocalLoading() {
    let bg, cone;

    try {
        const text = std.loadFile('assets/loading.json');

        if (text === null) {
            return;
        }

        const cfg = JSON.parse(text);
        const {width, height, coneX, coneY, coneW, coneH, levels, levelFrames, hold} = cfg;

        if (
            ![width, height, coneX, coneY, coneW, coneH, levels, levelFrames, hold].every(Number.isInteger) ||
            width !== mode.width ||
            height !== mode.height ||
            levels < 1 ||
            levelFrames < 1 ||
            hold < 0
        ) {
            throw new Error('Invalid loading layout');
        }

        bg = new Image('assets/loading_bg.png');
        cone = new Image('assets/loading_cone.png');

        if (!bg.ready() || !cone.ready() || cone.width !== coneW * levels || cone.height !== coneH) {
            throw new Error('Loading PNGs could not be loaded');
        }

        if (!bg.lock() || !cone.lock()) {
            throw new Error('Loading PNGs did not fit in video memory');
        }

        localLoading = {cfg, bg, cone, t: 0, wipe: 0};
    } catch (error) {
        if (bg) {
            bg.free();
        }

        if (cone) {
            cone.free();
        }

        console.log('BIC_BOOT local-loading-fallback ' + String(error));
    }
}

function drawWipe(k) {
    const off = (k - 2) * 37.2 - 1160,
        n = DRIP.length;

    for (let c = 0; c < n; c++) {
        const top = Math.max(0, DRIP[c][0] + off),
            bot = Math.min(550, DRIP[c][1] + off + 1);

        if (bot <= top) {
            continue;
        }

        let x0 = Math.floor(UI_OX + c * 2 * UI_K),
            x1 = Math.floor(UI_OX + (c * 2 + 2) * UI_K);

        if (c === 0) {
            x0 = 0;
        }

        if (c === n - 1) {
            x1 = mode.width;
        }

        const y0 = Math.floor(top * UI_K),
            y1 = Math.floor(bot * UI_K);
        const ty = top <= 0 ? 0 : y0,
            bh = (bot >= 550 ? mode.height : y1) - ty;

        if (x1 > x0 && bh > 0) {
            Draw.rect(x0, ty, x1 - x0, bh, BROWN);
        }
    }
}

function drawLocalLoading() {
    const {cfg, bg, cone, t, wipe} = localLoading;
    const {coneX, coneY, coneW, coneH, levels, levelFrames} = cfg;

    bg.draw(0, 0);
    const level = Math.min(levels - 1, Math.floor(t / levelFrames));

    cone.draw(coneX, coneY, {
        width: coneW,
        height: coneH,
        startx: level * coneW,
        starty: 0,
        endx: (level + 1) * coneW,
        endy: coneH
    });

    if (wipe >= 2) {
        drawWipe(wipe);
    }

    if (!localShown) {
        localShown = true;
        console.log('BIC_BOOT local-loading');
    }
}

console.log('BIC_BOOT entry');
Loop.run(
    {
        update() {
            if (startupError) {
                throw startupError;
            }

            if (localLoading) {
                localLoading.t++;
            }

            if (gameReady) {
                if (localLoading) {
                    const {levels, levelFrames, hold} = localLoading.cfg;

                    if (localLoading.t < levels * levelFrames + hold) {
                        return;
                    }

                    if (++localLoading.wipe < WIPE_COVERED) {
                        return;
                    }

                    localLoading.bg.free();
                    localLoading.cone.free();
                    localLoading = undefined;
                    handedOff = true;
                    gameReady.startGame({
                        bootMode: mode,
                        splashData: gameReady.splashData,
                        resumeTransition: WIPE_COVERED
                    });
                } else {
                    gameReady.startGame({bootMode: mode, splashData: gameReady.splashData});
                }

                gameReady = undefined;
                font.free();

                return;
            }

            if (!splashJob) {
                return;
            }

            const status = Archive.poll(splashJob);

            if (status.state === 'running') {
                return;
            }

            if (status.state !== 'done' && status.error?.code !== 'NOT_FOUND') {
                throw status.error || new Error('Startup read did not complete');
            }

            splashJob = undefined;
            import('./game/runtime.js')
                .then(({startGame}) => {
                    console.log('BIC_BOOT scripts-ready');
                    gameReady = {startGame, splashData: status.result};
                })
                .catch(error => {
                    startupError = error;
                });
        },
        draw() {
            if (handedOff) {
                Draw.rect(0, 0, mode.width, mode.height, BROWN);

                return;
            }

            if (localLoading) {
                drawLocalLoading();

                return;
            }

            Draw.rect(224, 158, 192, 130, border);
            Draw.rect(226, 160, 188, 126, panel);
            const step = Math.floor(Loop.getFrameCount() / 3) % 8;
            const selected = Math.min(step, 8 - step);

            for (let i = 0; i < 5; i++) {
                const y = 208 - (i === selected ? 6 : 0);

                Draw.rect(271 + 21 * i, y, 14, 14, i === selected ? active : idle);
            }

            loading.print(320, 262);

            if (firstFrame) {
                firstFrame = false;
                console.log('BIC_BOOT loading');
                setTimeout(() => {
                    loadLocalLoading();
                    splashJob = readPackAsync('ui', 'splash.bin');
                }, 0);
            }
        }
    },
    {clearColor: background, vsyncInterval: 2}
);
