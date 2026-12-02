const text = std.loadFile('framebuffer.txt');

export const FRAMEBUFFER = text && text.trim() === 'ct16' ? 'ct16' : 'ct24';
export const PSM = FRAMEBUFFER === 'ct16' ? Screen.CT16 : Screen.CT24;
const snap = c => Math.min(255, (c & 0xf8) + 4);

const KEEP = /^splash-bg/;

export function snapPalette(buffer, name) {
    if (FRAMEBUFFER !== 'ct16' || (name && KEEP.test(name))) {
        return buffer;
    }

    const p = new Uint8Array(buffer);

    for (let i = 0; i < p.length; i += 4) {
        p[i] = snap(p[i]);
        p[i + 1] = snap(p[i + 1]);
        p[i + 2] = snap(p[i + 2]);
    }

    return buffer;
}

export function color(r, game, b, a) {
    if (FRAMEBUFFER !== 'ct16' || (r === 128 && game === 128 && b === 128)) {
        return a === undefined ? Color.new(r, game, b) : Color.new(r, game, b, a);
    }

    return a === undefined ? Color.new(snap(r), snap(game), snap(b)) : Color.new(snap(r), snap(game), snap(b), a);
}
