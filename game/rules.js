import {LEVELS} from './levels.js';
export {LEVELS} from './levels.js';
export const FRUIT_ORDER = [3, 12, 6, 8, 4, 5, 10, 11, 9, 7];
let nativePathBuilder = null;

export function setPathBuilder(builder) {
    nativePathBuilder = builder;
}
export function rebuildPaths(game) {
    if (nativePathBuilder) {
        return nativePathBuilder(game);
    }

    return buildPathsJS(game);
}
const DX = [0, -1, 1, 0, 0],
    DY = [0, 0, 0, -1, 1],
    CLOCKWISE = [0, 3, 4, 2, 1],
    OPPOSITE = [0, 2, 1, 4, 3];
const SINGLE = new Set([36, 37, 38, 39, 43, 44, 45, 46, 47, 48, 49, 50, 51, 63, 64, 65, 66, 67, 68, 92, 93, 94]);
const DOUBLE_W = new Set([52, 53, 57]);
const DOUBLE_H = new Set([54, 55, 56]);

function index(game, x, y) {
    return x < 0 || y < 0 || x >= game.w || y >= game.h ? -1 : y * game.w + x;
}

function rand(game) {
    game.seed = (Math.imul(game.seed, 1664525) + 1013904223) >>> 0;

    return game.seed / 4294967296;
}

function createActor(type, x, y) {
    return {
        type,
        x: x + 0.5,
        y,
        tileX: x,
        tileY: y,
        dir: 4,
        moveDirection: 0,
        speed: 3,
        dead: false,
        timer: 0,
        flight: 0,
        leftTileHit: false,
        rightTileHit: false,
        randomTurnTimer: 0,
        action: 'Walk'
    };
}

function wallSquare(game, x, y, w, h, oy = 0) {
    for (let dy = oy; dy < h + oy; dy++) {
        for (let dx = 0; dx < w; dx++) {
            const i = index(game, x + dx, y + dy);

            if (i >= 0) {
                game.wall[i] = 1;
            }
        }
    }
}

export function createGame(levelIndex = 0, playerCount = 1, flavors = [0, 1]) {
    if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= LEVELS.length) {
        throw new RangeError('Level index must be 0..39');
    }

    const level = LEVELS[levelIndex],
        n = level.w * level.h;
    const game = {
        levelIndex,
        level,
        w: level.w,
        h: level.h,
        tiles: level.tiles,
        wall: new Uint8Array(n),
        ice: new Uint8Array(n),
        arrows: new Uint8Array(n),
        invisible: new Uint8Array(n),
        occupancy: new Array(n).fill(null),
        players: [],
        enemies: [],
        fruits: [],
        hazards: [],
        rays: [],
        phase: 0,
        fruitOrder: FRUIT_ORDER,
        currentFruit: 3,
        remaining: 0,
        totalRemaining: 0,
        time: 0,
        frame: 0,
        score: 0,
        status: 'playing',
        events: [],
        fx: [],
        seed: 0xbad1ce + levelIndex,
        accumulator: 0,
        path: new Int16Array(n),
        seePath: new Int16Array(n),
        jumpPath: new Int16Array(n),
        p1Path: new Int16Array(n),
        p2Path: new Int16Array(n),
        queue: [],
        iceTimer: new Int16Array(n),
        iceAction: new Uint8Array(n),
        pathDirty: true
    };

    for (let i = 0; i < n; i++) {
        const t = game.tiles[i],
            x = i % game.w,
            y = (i / game.w) | 0;

        if (t === 32 || SINGLE.has(t)) {
            wallSquare(game, x, y, 1, 1);
        }

        if (t === 34 || t === 35 || (t >= 40 && t <= 42)) {
            wallSquare(game, x, y, 2, 2);
        }

        if (DOUBLE_W.has(t)) {
            wallSquare(game, x, y, 2, 1);
        }

        if (DOUBLE_H.has(t)) {
            wallSquare(game, x, y, 1, 2);
        }

        if (t === 58 || t === 59) {
            wallSquare(game, x, y, 5, 3);
        }

        if (t === 60) {
            wallSquare(game, x, y, 4, 4);
        }

        if (t === 95) {
            wallSquare(game, x, y, 2, 2, -1);
        }

        if (t === 96) {
            game.hazards.push({type: 28, x, y, lit: true, timer: 0, disabled: false});
        }
    }

    for (const [type, x, y] of level.items) {
        const i = index(game, x, y);

        if (type === 1 || type === 2) {
            if (type <= playerCount) {
                const p = createActor(type, x, y);

                p.speed = 6;
                p.flavor = flavors[type - 1] || 0;
                p.score = 0;
                p.shootTimer = 0;
                p.fireHeld = false;
                p.turnTimer = 0;
                game.players.push(p);
                game.occupancy[i] = p;
            }
        } else if (type >= 3 && type <= 12) {
            const f = createActor(type, x, y);

            f.visible = false;
            f.collected = false;
            f.speed = type === 8 ? 2 : type === 10 ? 6 : type === 9 ? 1.5 : 3;
            f.dir = 3;
            game.fruits.push(f);
        } else if (type >= 13 && type <= 23) {
            const e = createActor(type, x, y);

            e.speed = type === 13 ? 1.5 : type === 15 ? 1 : type === 16 ? 4 : type === 19 ? 2 : 3;
            e.moves = 0;
            e.wait = 0;
            e.followP2Next = rand(game) >= 0.5;
            e.chasingPlayer = null;
            e.cycle = 0;
            e.rolling = false;
            e.animation = 0;
            game.enemies.push(e);
            game.occupancy[i] = e;
        } else if (type >= 24 && type <= 27) {
            game.arrows[i] = type - 23;
        } else if (type === 28 || type === 29) {
            game.hazards.push({type, x, y, lit: type === 28, timer: 0, disabled: false});
        } else if (type === 30) {
            game.invisible[i] = 1;
        } else if (type === 31) {
            game.ice[i] = 1;
        }
    }

    game.players.sort((a, b) => a.type - b.type);
    advanceWave(game, false);

    return game;
}

function advanceWave(game, notify = true) {
    while (game.phase < 10 && !game.fruits.some(fruit => fruit.type === FRUIT_ORDER[game.phase] && !fruit.collected)) {
        game.phase++;
    }

    game.currentFruit = FRUIT_ORDER[game.phase] || 0;
    game.remaining = 0;
    game.totalRemaining = 0;

    for (const fruit of game.fruits) {
        const wasVisible = fruit.visible;

        fruit.visible = !fruit.collected && fruit.type === game.currentFruit;

        if (fruit.visible && !wasVisible) {
            fruit.appearTimer = 20;
            game.fx.push({n: 'a', t: fruit.type, x: fruit.x, y: fruit.y});
        }

        if (!fruit.collected) {
            game.totalRemaining++;
        }

        if (fruit.visible) {
            game.remaining++;
        }
    }

    if (game.phase >= 10) {
        game.status = 'won';
        game.bonus = Math.max(0, Math.floor((121 * 25 - game.frame) / 50)) * 10;
        game.score += game.bonus;

        if (notify) {
            game.events.push('win');
        }
    } else if (notify) {
        game.events.push('wave');
    }
}

function kill(game, player) {
    if (player && !player.dead && game.status === 'playing') {
        player.dead = true;
        game.pathDirty = true;
        game.events.push('hurt');
        const i = index(game, player.tileX, player.tileY);

        if (game.occupancy[i] === player) {
            game.occupancy[i] = null;
        }
    }
}

function free(game, actor, x, y, fruit = false, ignoreIce = false) {
    const i = index(game, x, y);

    if (i < 0 || game.wall[i] || (!ignoreIce && game.ice[i])) {
        return false;
    }

    if (actor.type <= 2 && game.invisible[i]) {
        return false;
    }

    const o = game.occupancy[i];

    if (o && !o.dead && o !== actor) {
        if (fruit) {
            return false;
        }

        return actor.type <= 2 ? o.type >= 13 : o.type <= 2;
    }

    if (
        fruit &&
        game.fruits.some(
            fruit => fruit !== actor && !fruit.collected && fruit.visible && fruit.tileX === x && fruit.tileY === y
        )
    ) {
        return false;
    }

    if (
        actor.type === 13 &&
        game.fruits.some(fruit => fruit.type === 9 && !fruit.collected && fruit.tileX === x && fruit.tileY === y)
    ) {
        return false;
    }

    return true;
}

function startMove(game, actor, d, fruit = false, distance = 1) {
    const x = actor.tileX + DX[d] * distance,
        y = actor.tileY + DY[d] * distance,
        i = index(game, x, y);

    if (!d || !free(game, actor, x, y, fruit)) {
        return false;
    }

    if (!fruit) {
        const old = index(game, actor.tileX, actor.tileY);

        if (game.occupancy[old] === actor) {
            game.occupancy[old] = null;
        }

        const o = game.occupancy[i];

        if (o) {
            if (o.type <= 2) {
                kill(game, o);
            } else if (actor.type <= 2) {
                kill(game, actor);
            }
        }

        game.occupancy[i] = actor;
    }

    actor.tileX = x;
    actor.tileY = y;
    actor.dir = d;
    actor.moveDirection = d;

    if (actor.type <= 2) {
        game.pathDirty = true;
    }

    return true;
}

function movement(actor) {
    if (!actor.moveDirection) {
        return false;
    }

    const tx = actor.tileX + 0.5,
        ty = actor.tileY,
        amount = actor.speed / 36;

    if (actor.moveDirection === 1) {
        actor.x = Math.max(tx, actor.x - amount);
    }

    if (actor.moveDirection === 2) {
        actor.x = Math.min(tx, actor.x + amount);
    }

    if (actor.moveDirection === 3) {
        actor.y = Math.max(ty, actor.y - amount);
    }

    if (actor.moveDirection === 4) {
        actor.y = Math.min(ty, actor.y + amount);
    }

    if (Math.abs(actor.x - tx) < 1e-7 && Math.abs(actor.y - ty) < 1e-7) {
        actor.x = tx;
        actor.y = ty;
        actor.moveDirection = 0;

        return true;
    }

    return false;
}

export function buildPathsJS(game) {
    const INF = 32767,
        fields = [game.path, game.jumpPath, game.seePath, game.p1Path, game.p2Path];

    for (const field of fields) {
        field.fill(INF);
    }

    for (let i = 0; i < game.wall.length; i++) {
        if (game.wall[i]) {
            game.path[i] = 0;
            game.jumpPath[i] = 0;
        }
    }

    const queue = game.queue;

    queue.length = 0;
    let head = 0;

    for (let k = 0; k < game.players.length; k++) {
        const player = game.players[k];

        if (player.dead) {
            continue;
        }

        const i = index(game, player.tileX, player.tileY);

        game.path[i] = game.jumpPath[i] = game.seePath[i] = 1;
        (k ? game.p2Path : game.p1Path)[i] = 1;
        queue.push(i);
    }

    function add(x, y, path, jump, see, p1, p2) {
        const j = index(game, x, y);

        if (j < 0 || game.wall[j]) {
            return;
        }

        let changed = false;

        if (!game.ice[j]) {
            if (game.path[j] > path) {
                game.path[j] = path;
                game.seePath[j] = path;
                changed = true;
            }

            if (game.jumpPath[j] > jump) {
                game.jumpPath[j] = jump;
                changed = true;
            }

            if (game.p1Path[j] > p1) {
                game.p1Path[j] = p1;
                changed = true;
            }

            if (game.p2Path[j] > p2) {
                game.p2Path[j] = p2;
                changed = true;
            }
        }

        if (game.ice[j]) {
            see = Math.min(INF, see + 1);
        }

        if (game.seePath[j] > see) {
            game.seePath[j] = see;
            changed = true;
        }

        if (changed) {
            queue.push(j);
        }
    }

    while (head < queue.length) {
        const i = queue[head++],
            x = i % game.w,
            y = (i / game.w) | 0;

        for (let d = 1; d <= 4; d++) {
            add(
                x + DX[d],
                y + DY[d],
                Math.min(INF, game.path[i] + 1),
                Math.min(INF, game.jumpPath[i] + 1),
                Math.min(INF, game.seePath[i] + 1),
                Math.min(INF, game.p1Path[i] + 1),
                Math.min(INF, game.p2Path[i] + 1)
            );
        }

        for (let d = 1; d <= 4; d++) {
            add(x + DX[d] * 2, y + DY[d] * 2, INF, Math.min(INF, game.jumpPath[i] + 10), INF, INF, INF);
        }
    }
}

function randomDirection(game, actor, fruit = false) {
    const LEFT = [0, 4, 3, 1, 2],
        RIGHT = CLOCKWISE;
    let d = actor.dir || 1;

    function at(dir) {
        const x = actor.tileX + DX[dir],
            y = actor.tileY + DY[dir],
            i = index(game, x, y);

        if (i < 0 || game.wall[i] || game.ice[i]) {
            return false;
        }

        const o = game.occupancy[i];

        if (o && (fruit || o.type > 2)) {
            return false;
        }

        return !game.fruits.some(
            f => f !== actor && !f.collected && (fruit || f.visible) && f.tileX === x && f.tileY === y
        );
    }

    const front = at(d),
        left = at(LEFT[d]),
        right = at(RIGHT[d]);

    if (!left) {
        actor.leftTileHit = true;
    } else if (!right) {
        actor.rightTileHit = true;
    }

    if (actor.leftTileHit && left) {
        if (rand(game) >= 0.5) {
            d = LEFT[d];
        }

        actor.leftTileHit = actor.rightTileHit = false;
    } else if (actor.rightTileHit && right) {
        if (rand(game) >= 0.5) {
            d = RIGHT[d];
        }

        actor.leftTileHit = actor.rightTileHit = false;
    }

    const entry = actor.dir || 1;

    if (!front && left && right) {
        d = rand(game) >= 0.5 ? LEFT[entry] : RIGHT[entry];
    } else if (!front && left && !right) {
        d = LEFT[entry];
    } else if (!front && !left && right) {
        d = RIGHT[entry];
    } else if (!front && !left && !right) {
        d = OPPOSITE[entry];
    }

    if (actor.randomTurnTimer <= 0) {
        const choose = rand(game) < 0.5 ? 1 : 2;

        if ((choose === 1 && left) || (choose === 2 && right)) {
            d = choose === 1 ? LEFT[entry] : RIGHT[entry];
        }

        actor.randomTurnTimer = Math.floor(rand(game) * 10 + 5);
    } else {
        actor.randomTurnTimer--;
    }

    actor.dir = d;

    return free(game, actor, actor.tileX + DX[d], actor.tileY + DY[d], fruit) ? d : 0;
}

function chaseDirection(game, actor, field = game.path, flee = false, fruit = false) {
    let best = field[index(game, actor.tileX, actor.tileY)],
        result = 0;

    for (let d = 1; d <= 4; d++) {
        const x = actor.tileX + DX[d],
            y = actor.tileY + DY[d],
            i = index(game, x, y);

        if (i < 0 || !free(game, actor, x, y, fruit)) {
            continue;
        }

        const v = field[i];

        if (flee ? v > best : v < best) {
            best = v;
            result = d;
        }
    }

    return result;
}

function markIce(game, i, action) {
    if (i < 0 || !game.ice[i]) {
        return;
    }

    if (game.iceAction[i] === action) {
        return;
    }

    if (!game.iceAction[i] || action === 2) {
        if (!game.iceAction[i]) {
            (game.iceActive || (game.iceActive = [])).push(i);
        }

        const elapsed = game.iceAction[i] === 1 ? 29 - game.iceTimer[i] : 0;

        game.iceAction[i] = action;
        game.iceRev = (game.iceRev || 0) + 1;
        game.iceTimer[i] = action === 1 ? 29 : action === 2 ? Math.max(1, 12 - elapsed) : 46;
    }
}

function iceTick(game) {
    const list = game.iceActive;

    if (!list || !list.length) {
        return;
    }

    for (let k = list.length - 1; k >= 0; k--) {
        const i = list[k];

        if (!game.iceAction[i]) {
            list[k] = list[list.length - 1];
            list.pop();
            continue;
        }

        if (--game.iceTimer[i] <= 0) {
            game.ice[i] = 0;
            game.iceAction[i] = 0;
            game.pathDirty = true;
            game.iceRev = (game.iceRev || 0) + 1;
            list[k] = list[list.length - 1];
            list.pop();
        }
    }
}

function rayUpdate(game) {
    for (let r = game.rays.length - 1; r >= 0; r--) {
        const ray = game.rays[r];

        if (++ray.timer < 3) {
            continue;
        }

        ray.timer = 0;
        ray.x += DX[ray.dir];
        ray.y += DY[ray.dir];
        ray.range++;
        const i = index(game, ray.x, ray.y);
        let stop = i < 0 || game.wall[i] || game.invisible[i];

        if (!stop) {
            if (ray.adding === null) {
                ray.adding = !(game.ice[i] || game.occupancy[i]);
            }

            if (game.arrows[i] && game.arrows[i] !== ray.dir) {
                ray.dir = game.arrows[i];
                game.events.push('directional');
            }

            if (ray.adding) {
                if (game.ice[i] || game.occupancy[i]) {
                    stop = true;
                } else {
                    game.ice[i] = 1;
                    game.pathDirty = true;
                    game.iceRev = (game.iceRev || 0) + 1;

                    if (ray.range === 1) {
                        game.events.push('ice');
                    }
                }
            } else if (game.ice[i]) {
                markIce(game, i, 1);

                if (ray.range === 1) {
                    game.events.push('break');
                }
            } else {
                stop = true;
            }
        }

        if (stop || ray.range > game.w * game.h * 4) {
            game.rays.splice(r, 1);
        }
    }
}

function shoot(game, p) {
    const i = index(game, p.tileX + DX[p.dir], p.tileY + DY[p.dir]);

    if (i < 0 || game.wall[i]) {
        return;
    }

    game.rays.push({x: p.tileX, y: p.tileY, dir: p.dir, timer: 0, range: 0, adding: null});
}

function playerTick(game, player, input) {
    if (player.dead) {
        return;
    }

    const fire = !!input.fire;

    if (!player.moveDirection && !player.shootTimer) {
        let d = input.dx < 0 ? 1 : input.dx > 0 ? 2 : input.dy < 0 ? 3 : input.dy > 0 ? 4 : 0;

        if (d) {
            player.dir = d;

            if (player.turnTimer >= 2) {
                startMove(game, player, d);
            }

            player.turnTimer++;
        } else {
            player.turnTimer = 0;
        }
    }

    if (fire && !player.fireHeld && !player.shootTimer) {
        const i = index(game, player.tileX + DX[player.dir], player.tileY + DY[player.dir]);

        if (i >= 0 && !game.wall[i]) {
            player.shootTimer = 1;
            player.shootBreak = !!game.ice[i];
        }
    }

    player.fireHeld = fire;

    if (player.shootTimer) {
        if (player.shootTimer === 9 && player.shootBreak) {
            game.events.push('kick');
        }

        if (player.shootTimer === 7) {
            shoot(game, player);
        }

        if (++player.shootTimer > (player.shootBreak ? 15 : 12)) {
            player.shootTimer = 0;

            if (player.shootBreak) {
                player.dir = 4;
            }
        }
    }

    movement(player);
}

function breakIce(game, e, d) {
    const x = e.tileX + DX[d],
        y = e.tileY + DY[d],
        i = index(game, x, y);

    if (i < 0 || !game.ice[i]) {
        return false;
    }

    if (e.type === 18) {
        for (let yy = -1; yy <= 1; yy++) {
            for (let xx = -1; xx <= 1; xx++) {
                const j = index(game, e.tileX + xx, e.tileY + yy);

                if (j >= 0) {
                    markIce(game, j, 2);
                }
            }
        }
    } else if (e.type === 17) {
        let xx = x,
            yy = y,
            j = i;

        while (j >= 0 && game.ice[j] && !game.wall[j]) {
            markIce(game, j, 2);
            xx += DX[d];
            yy += DY[d];
            j = index(game, xx, yy);
        }
    } else {
        markIce(game, i, 2);
    }

    game.pathDirty = true;
    game.events.push('enemyBreak');

    return true;
}

function teleport(game, actor, fruit = false) {
    const n = game.wall.length,
        start = (rand(game) * n) | 0;

    for (let k = 0; k < n; k++) {
        const j = (start + k) % n,
            x = j % game.w,
            y = (j / game.w) | 0;

        if (
            !free(game, actor, x, y, fruit) ||
            game.fruits.some(fruit => !fruit.collected && fruit.tileX === x && fruit.tileY === y)
        ) {
            continue;
        }

        if (!fruit) {
            const old = index(game, actor.tileX, actor.tileY);

            if (game.occupancy[old] === actor) {
                game.occupancy[old] = null;
            }

            game.occupancy[j] = actor;
        }

        actor.tileX = x;
        actor.tileY = y;
        actor.x = x + 0.5;
        actor.y = y;
        actor.moveDirection = 0;

        return true;
    }

    return false;
}

function fieldDirection(game, actor, field, value, fallback = false) {
    for (let d = 1; d <= 4; d++) {
        const i = index(game, actor.tileX + DX[d], actor.tileY + DY[d]);

        if (i >= 0 && field[i] === value && free(game, actor, actor.tileX + DX[d], actor.tileY + DY[d])) {
            return d;
        }
    }

    if (fallback) {
        for (let d = 1; d <= 4; d++) {
            const i = index(game, actor.tileX + DX[d], actor.tileY + DY[d]);

            if (i >= 0 && field[i] < value && free(game, actor, actor.tileX + DX[d], actor.tileY + DY[d])) {
                return d;
            }
        }
    }

    return 0;
}

function chaseBest(game, actor, field) {
    let best = 32767,
        result = 0;

    for (let d = 1; d <= 4; d++) {
        const i = index(game, actor.tileX + DX[d], actor.tileY + DY[d]);

        if (i >= 0 && field[i] < best && free(game, actor, actor.tileX + DX[d], actor.tileY + DY[d])) {
            best = field[i];
            result = d;
        }
    }

    return result;
}

function towerNext(game, e) {
    e.moves++;

    if (e.moves > 8 && rand(game) > 0.6) {
        e.action = 'TeleportOut';
        e.animation = 0;

        return;
    }

    const field = game.path,
        value = field[index(game, e.tileX, e.tileY)];
    let d = value < 32767 ? fieldDirection(game, e, field, value - 1) : randomDirection(game, e);

    if (d) {
        startMove(game, e, d);
    }

    e.action = 'Walk';
    e.cycle = 0;
}

function flyingTick(game, e) {
    if (e.wait > 0) {
        e.wait--;
        e.action = 'Land';

        return;
    }

    if (e.flying) {
        e.flyTime++;

        if (e.flyTime === 16) {
            game.events.push('duck');
        }

        if (e.pose === 1) {
            e.action = 'Climb';

            if (e.flight < 36) {
                e.flight += 4;
                e.above = e.dir === 3 || e.flight >= 18;
            } else {
                e.pose = 2;
            }
        } else if (e.pose === 2) {
            e.action = 'Fly';

            if (e.flyAlong < 36) {
                e.x += (DX[e.dir] * 2) / 36;
                e.y += (DY[e.dir] * 2) / 36;
                e.flyAlong++;
            } else {
                e.flyAlong = 0;
                e.pose = 3;
            }
        } else {
            e.action = 'Fall';
            e.flight -= 4;

            if (e.dir !== 4) {
                e.above = false;
            }

            if (e.flight <= 0) {
                e.flight = 0;
                e.x = e.tileX + 0.5;
                e.y = e.tileY;
                e.flying = false;
                e.above = false;
                e.wait = 15;
                e.action = 'Land';
            }
        }

        return;
    }

    const value = game.jumpPath[index(game, e.tileX, e.tileY)];

    if (!e.moveDirection) {
        let jump = 0;

        for (let d = 1; d <= 4; d++) {
            const m = index(game, e.tileX + DX[d], e.tileY + DY[d]),
                j = index(game, e.tileX + DX[d] * 2, e.tileY + DY[d] * 2);

            if (
                m >= 0 &&
                j >= 0 &&
                game.jumpPath[j] === value - 10 &&
                (game.wall[m] || game.ice[m]) &&
                !game.wall[j] &&
                !game.ice[j] &&
                !game.occupancy[j]
            ) {
                jump = d;
            }
        }

        if (jump) {
            if (startMove(game, e, jump, false, 2)) {
                e.moveDirection = 0;
                e.flying = true;
                e.pose = 1;
                e.flyAlong = 0;
                e.flyTime = 0;
                e.action = 'Climb';
                e.flight = 4;
                e.above = e.dir === 3;
            }

            return;
        }

        const d =
            value < 32767
                ? fieldDirection(game, e, game.jumpPath, value - 1) || fieldDirection(game, e, game.jumpPath, value + 1)
                : randomDirection(game, e);

        if (d) {
            startMove(game, e, d);
        }
    }

    movement(e);
    e.action = 'Walk';
}

function enemyTick(game, enemy) {
    if (enemy.dead) {
        return;
    }

    if (enemy.type === 20) {
        flyingTick(game, enemy);

        return;
    }

    if (enemy.type === 22) {
        if (enemy.action === 'TeleportOut') {
            if (++enemy.animation >= 89) {
                teleport(game, enemy);
                enemy.action = 'TeleportIn';
                enemy.animation = 0;
                game.events.push('teleport');
            }

            return;
        }

        if (enemy.action === 'TeleportIn') {
            if (++enemy.animation >= 88) {
                enemy.moves = 0;
                towerNext(game, enemy);
            }

            return;
        }

        enemy.cycle++;

        if (enemy.cycle >= 15 && enemy.cycle <= 26) {
            movement(enemy);
        }

        if (enemy.cycle === 27) {
            enemy.stomp = 15;
            game.events.push('stomp');
            game.fx.push({n: 'stomp', x: enemy.x, y: enemy.y});
        }

        if (enemy.stomp > 0) {
            enemy.stomp--;
        }

        if (enemy.cycle >= 35) {
            towerNext(game, enemy);
        }

        return;
    }

    if (enemy.type >= 17 && enemy.type <= 19) {
        if (enemy.action === 'Break') {
            enemy.animation++;
            const hit = enemy.type === 17 ? 45 : enemy.type === 18 ? 13 : 91,
                end = enemy.type === 17 ? 58 : enemy.type === 18 ? 55 : 103;

            if (
                enemy.type === 17
                    ? enemy.animation === 43
                    : enemy.type === 18
                      ? enemy.animation === 11
                      : enemy.animation === 32 || enemy.animation === 62 || enemy.animation === 87
            ) {
                game.events.push(enemy.type === 17 ? 'squidElectric' : enemy.type === 18 ? 'squidPound' : 'squidSlap');
            }

            if (enemy.type === 19 && (enemy.animation === 35 || enemy.animation === 65)) {
                const ti = index(game, enemy.tileX + DX[enemy.dir], enemy.tileY + DY[enemy.dir]);

                if (ti >= 0 && game.ice[ti]) {
                    game.fx.push({n: 'flash', x: enemy.tileX + DX[enemy.dir], y: enemy.tileY + DY[enemy.dir]});
                }
            }

            if (enemy.animation === hit) {
                breakIce(game, enemy, enemy.dir);
            }

            if (enemy.animation >= end) {
                enemy.action = 'Walk';
            }

            return;
        }

        const value = game.seePath[index(game, enemy.tileX, enemy.tileY)];

        if (!enemy.moveDirection) {
            let d =
                value < 32767
                    ? fieldDirection(game, enemy, game.seePath, value - 1, true)
                    : randomDirection(game, enemy);

            if (d) {
                startMove(game, enemy, d);
            }

            if (!enemy.moveDirection && value < 32767) {
                for (let k = 1; k <= 4; k++) {
                    const i = index(game, enemy.tileX + DX[k], enemy.tileY + DY[k]);

                    if (i >= 0 && !game.wall[i] && game.ice[i]) {
                        d = k;
                    }
                }

                if (d) {
                    enemy.dir = d;
                    enemy.action = 'Break';
                    enemy.animation = 0;

                    return;
                }
            }
        }

        movement(enemy);

        return;
    }

    if (enemy.type === 23) {
        if (++enemy.timer > 180) {
            enemy.timer = 0;
            enemy.animation = 35;

            if (enemy.chasingPlayer) {
                enemy.action = 'Retract';
            } else {
                let target = enemy.followP2Next && game.players.length > 1 ? game.players[1] : game.players[0];

                if (target.dead) {
                    target = game.players.find(player => !player.dead) || target;
                }

                enemy.chasingPlayer = target;
                enemy.followP2Next = !enemy.followP2Next;
                enemy.action = 'Popup';
            }

            game.events.push('changeFlower');
        }

        if (enemy.animation > 0) {
            if (--enemy.animation === 0) {
                if (enemy.action === 'Retract') {
                    enemy.chasingPlayer = null;
                }

                enemy.action = 'Walk';
            }

            return;
        }

        enemy.speed = enemy.chasingPlayer ? 5.5 : 3;
        movement(enemy);

        if (!enemy.moveDirection) {
            const field = enemy.chasingPlayer === game.players[1] ? game.p2Path : game.p1Path;
            let d = enemy.chasingPlayer ? chaseBest(game, enemy, field) : 0;

            if (!d) {
                d = randomDirection(game, enemy);
            }

            if (d) {
                startMove(game, enemy, d);
            }
        }

        return;
    }

    if (enemy.type === 21) {
        if (enemy.animation > 0) {
            enemy.animation--;

            if (!enemy.animation) {
                enemy.action = enemy.rolling ? 'Roll' : 'Walk';
            }

            return;
        }

        enemy.speed = enemy.rolling ? 10 : 3;
        const arrived = movement(enemy);

        if (enemy.moveDirection) {
            return;
        }

        if (enemy.rolling) {
            if (!startMove(game, enemy, enemy.dir)) {
                enemy.rolling = false;
                enemy.action = 'EndRoll';
                enemy.animation = 18;
                game.events.push('logHit');
                game.fx.push({n: 'stomp', x: enemy.x, y: enemy.y});
            }

            return;
        }

        if (arrived) {
            for (const d of [3, 4, 1, 2]) {
                if (d === OPPOSITE[enemy.dir]) {
                    continue;
                }

                let x = enemy.tileX,
                    y = enemy.tileY,
                    found = false;

                for (let dist = 1; dist < 100; dist++) {
                    x += DX[d];
                    y += DY[d];
                    const i = index(game, x, y);

                    if (i < 0 || game.wall[i] || game.ice[i]) {
                        break;
                    }

                    const o = game.occupancy[i];

                    if (o && o.type <= 2) {
                        found = dist > 1;
                        break;
                    }
                }

                if (found) {
                    enemy.dir = d;
                    enemy.rolling = true;
                    enemy.action = 'StartRoll';
                    enemy.animation = 18;
                    startMove(game, enemy, d);

                    return;
                }
            }
        }

        const d = randomDirection(game, enemy);

        if (d) {
            startMove(game, enemy, d);
        }

        return;
    }

    movement(enemy);

    if (enemy.moveDirection) {
        return;
    }

    let d = 0;

    if (enemy.type === 13) {
        d = enemy.dir;

        for (let k = 0; k < 4; k++) {
            if (free(game, enemy, enemy.tileX + DX[d], enemy.tileY + DY[d])) {
                break;
            }

            d = CLOCKWISE[d];
        }
    } else if (enemy.type === 15) {
        d = randomDirection(game, enemy);
    } else {
        const value = game.path[index(game, enemy.tileX, enemy.tileY)];

        d = value < 32767 ? fieldDirection(game, enemy, game.path, value - 1) : randomDirection(game, enemy);
    }

    if (d) {
        startMove(game, enemy, d);
    }

    enemy.action = enemy.moveDirection ? 'Walk' : 'Stand';
}

function fruitTick(game, fruit) {
    if (!fruit.visible || fruit.collected) {
        return;
    }

    fruit.timer++;

    if (fruit.appearTimer > 0) {
        fruit.appearTimer--;
    }

    const mobile = fruit.type === 8 || fruit.type === 9 || fruit.type === 10 || fruit.type === 11;

    if (fruit.type === 12) {
        if (game.ice[index(game, fruit.tileX, fruit.tileY)]) {
            fruit.teleportAnimation = 0;
            fruit.action = 'Shadow';
        } else if (fruit.teleportAnimation > 0) {
            fruit.teleportAnimation++;
            fruit.action = fruit.teleportAnimation < 93 ? 'TeleportOut' : 'TeleportIn';

            if (fruit.teleportAnimation === 79) {
                game.events.push('cherry');
            }

            if (fruit.teleportAnimation === 93) {
                teleport(game, fruit, true);
                game.events.push('teleport');
            }

            if (fruit.teleportAnimation >= 175) {
                fruit.teleportAnimation = 0;
                fruit.action = 'Normal';
            }
        }

        if (fruit.timer > 200) {
            fruit.teleportAnimation = 1;
            fruit.timer = -100;
            fruit.action = 'TeleportOut';
        }
    } else if (mobile) {
        let animate = !(fruit.appearTimer > 0);

        if (fruit.type === 11 && fruit.flying) {
            fruit.jumpAnimation = (fruit.jumpAnimation || 0) + 1;
            fruit.tooHigh = fruit.jumpAnimation >= 21 && fruit.jumpAnimation < 75;

            if (fruit.flight < 36) {
                fruit.flight = Math.min(36, fruit.flight + 4);
                animate = false;
            } else if (fruit.jumpAnimation < 26 || !fruit.moveDirection) {
                animate = false;
            }

            if (fruit.jumpAnimation >= 77) {
                fruit.flying = false;
                fruit.tooHigh = false;
                animate = false;
            }
        }

        if (fruit.type === 11 && !fruit.flying && fruit.flight > 0) {
            fruit.flight = Math.max(0, fruit.flight - 4);
            animate = false;
        }

        if (animate) {
            movement(fruit);

            if (!fruit.moveDirection && !fruit.flying) {
                let d = 0;

                if (fruit.type === 9) {
                    d = fruit.dir;

                    for (let k = 0; k < 4; k++) {
                        if (free(game, fruit, fruit.tileX + DX[d], fruit.tileY + DY[d], true)) {
                            break;
                        }

                        d = CLOCKWISE[d];
                    }
                } else if (fruit.type === 11) {
                    d = fruit.dir;
                    const mx = fruit.tileX + DX[d],
                        my = fruit.tileY + DY[d],
                        m = index(game, mx, my);
                    const fruitBetween = game.fruits.some(
                        other => other !== fruit && !other.collected && other.tileX === mx && other.tileY === my
                    );

                    if (
                        m >= 0 &&
                        !free(game, fruit, mx, my, true) &&
                        !game.occupancy[m] &&
                        !fruitBetween &&
                        free(game, fruit, fruit.tileX + DX[d] * 2, fruit.tileY + DY[d] * 2, true)
                    ) {
                        fruit.flying = true;
                        fruit.flight = 0;
                        fruit.jumpAnimation = 0;
                        fruit.speed = 2;
                        startMove(game, fruit, d, true, 2);
                        game.events.push('pineapple');
                    } else {
                        fruit.speed = 3;
                        d = randomDirection(game, fruit, true);
                    }
                } else {
                    d = chaseDirection(game, fruit, game.path, true, true) || randomDirection(game, fruit, true);
                }

                if (d && !fruit.moveDirection) {
                    startMove(game, fruit, d, true);
                }
            }
        }
    }

    if ((!mobile && game.ice[index(game, fruit.tileX, fruit.tileY)]) || fruit.tooHigh) {
        return;
    }

    for (const player of game.players) {
        if (
            !player.dead &&
            (mobile
                ? Math.abs(player.x - fruit.x) < 1 && Math.abs(player.y - fruit.y) < 1
                : player.tileX === fruit.tileX && player.tileY === fruit.tileY)
        ) {
            fruit.collected = true;
            fruit.visible = false;
            player.score += 50;
            game.score += 50;
            game.events.push('fruit');
            game.fx.push({n: 'c', t: fruit.type, x: fruit.x, y: fruit.y});
            break;
        }
    }
}

function hazardTick(game, hazard) {
    const i = index(game, hazard.x, hazard.y);

    if (hazard.type === 29) {
        if (game.ice[i] && !game.iceAction[i]) {
            markIce(game, i, 3);
            game.events.push('melt');
        }

        return;
    }

    if (game.ice[i] || hazard.disabled) {
        hazard.lit = false;
        hazard.timer = 0;
    } else if (!hazard.lit && ++hazard.timer > 177) {
        hazard.lit = true;
    }

    if (hazard.lit) {
        for (const player of game.players) {
            if (!player.dead && player.tileX === hazard.x && player.tileY === hazard.y) {
                kill(game, player);
                hazard.disabled = true;
            }
        }
    }
}

function tick(game, inputs) {
    game.frame++;
    game.time = game.frame / 30;
    iceTick(game);
    rayUpdate(game);

    for (const hazard of game.hazards) {
        hazardTick(game, hazard);
    }

    for (let k = 0; k < game.players.length; k++) {
        playerTick(game, game.players[k], inputs[k] || {});
    }

    if (game.pathDirty) {
        const at = game.profilePaths ? Date.now() : 0;

        rebuildPaths(game);

        if (game.profilePaths) {
            const elapsed = Date.now() - at;

            game.profilePaths.calls++;
            game.profilePaths.totalMs += elapsed;
            game.profilePaths.maxMs = Math.max(game.profilePaths.maxMs, elapsed);
        }

        game.pathDirty = false;
    }

    for (const enemy of game.enemies) {
        enemyTick(game, enemy);
    }

    for (const fruit of game.fruits) {
        fruitTick(game, fruit);
    }

    if (game.players.every(player => player.dead)) {
        game.status = 'lost';
        game.events.push('lose');

        return;
    }

    if (!game.fruits.some(fruit => fruit.visible && !fruit.collected)) {
        advanceWave(game);
    } else {
        game.remaining = 0;
        game.totalRemaining = 0;

        for (const fruit of game.fruits) {
            if (fruit.visible && !fruit.collected) {
                game.remaining++;
            }

            if (!fruit.collected) {
                game.totalRemaining++;
            }
        }
    }
}

export function aftermath(game, dt = 1 / 30) {
    game.events.length = 0;
    game.fx.length = 0;

    if (game.status === 'playing') {
        return game;
    }

    game.afterAcc = (game.afterAcc || 0) + Math.max(0, Math.min(0.25, dt));
    let count = 0;

    while (game.afterAcc + 1e-10 >= 1 / 30 && count++ < 8) {
        game.afterAcc -= 1 / 30;
        iceTick(game);
        rayUpdate(game);

        for (const hazard of game.hazards) {
            hazardTick(game, hazard);
        }

        if (game.pathDirty) {
            rebuildPaths(game);
            game.pathDirty = false;
        }

        for (const enemy of game.enemies) {
            enemyTick(game, enemy);
        }

        for (const fruit of game.fruits) {
            fruitTick(game, fruit);
        }
    }

    return game;
}
export function step(game, inputs = [], dt = 1 / 30) {
    game.events.length = 0;
    game.fx.length = 0;

    if (game.status !== 'playing') {
        return game;
    }

    game.accumulator += Math.max(0, Math.min(0.25, dt));
    let count = 0;

    while (game.accumulator + 1e-10 >= 1 / 30 && game.status === 'playing' && count++ < 8) {
        game.accumulator -= 1 / 30;
        tick(game, inputs);
    }

    return game;
}
