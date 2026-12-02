import * as std from 'std';
const DIR = 'mc0:/BADICECREAM';
const ICON = 'vanilla2.ico',
    OLD_ICONS = ['icon.ico', 'vanilla.ico'];
const PATH = DIR + '/save.json';

export function createStore() {
    const data = {version: 1, unlocked: 1, best: Array(40).fill(0), music: true, sfx: true, flavors: [0, 1]};
    let job = null,
        pending = false,
        state = 'NO MEMORY CARD';

    try {
        if (MemoryCard.getInfo(0).connected) {
            state = 'MEMORY CARD READY';

            if (MemoryCard.exists(PATH)) {
                const d = MemoryCard.readJSON(PATH);

                if (d && d.version === 1) {
                    data.unlocked = Math.max(1, Math.min(40, d.unlocked | 0));

                    if (Array.isArray(d.best) && d.best.length === 40) {
                        data.best = d.best.map(n => Math.max(0, Math.min(9999999, Number(n) || 0)));
                    }

                    if (Array.isArray(d.flavors) && d.flavors.length === 2) {
                        data.flavors = d.flavors.map(n => Math.max(0, Math.min(2, n | 0)));
                    }

                    data.music = d.music !== false;
                    data.sfx = d.sfx !== false;
                    state = 'PROGRESS LOADED';
                }
            }
        }
    } catch (error) {
        state = 'NO MEMORY CARD';
    }

    return {
        data,
        get state() {
            return state;
        },
        save() {
            if (job) {
                pending = true;

                return;
            }

            try {
                if (!MemoryCard.getInfo(0).connected) {
                    state = 'NO MEMORY CARD';

                    return;
                }

                if (!MemoryCard.exists(DIR)) {
                    MemoryCard.mkdir(DIR);
                }

                if (!MemoryCard.exists(DIR + '/' + ICON)) {
                    const f = std.open('assets/save/' + ICON, 'rb');

                    if (f) {
                        f.seek(0, std.SEEK_END);
                        const bytes = new ArrayBuffer(f.tell());

                        f.seek(0, std.SEEK_SET);
                        f.read(bytes, 0, bytes.byteLength);
                        f.close();
                        MemoryCard.writeFile(DIR + '/' + ICON, bytes);
                        MemoryCard.writeFile(
                            DIR + '/icon.sys',
                            MemoryCard.createIconSys({title: 'Bad Ice Cream', icon: ICON})
                        );

                        for (const old of OLD_ICONS) {
                            if (MemoryCard.exists(DIR + '/' + old)) {
                                MemoryCard.remove(DIR + '/' + old);
                            }
                        }
                    }
                }

                job = MemoryCard.writeJSONAsync(PATH, JSON.parse(JSON.stringify(data)), {atomic: true});
                state = 'SAVING...';
            } catch (error) {
                state = 'SAVE UNAVAILABLE';
            }
        },
        poll() {
            if (!job) {
                return;
            }

            try {
                const result = MemoryCard.poll(job);

                if (result.state === 'running') {
                    return;
                }

                state = result.state === 'done' ? 'PROGRESS SAVED' : 'SAVE UNAVAILABLE';
            } catch (error) {
                state = 'SAVE UNAVAILABLE';
            }

            job = null;

            if (pending) {
                pending = false;
                this.save();
            }
        }
    };
}
