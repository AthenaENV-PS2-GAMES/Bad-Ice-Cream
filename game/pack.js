export function packFile(folder, name) {
    const base = name.replace(/\.bin$/, '').replace(/-/g, '_');

    return 'assets/' + folder + '/' + base + '.gz';
}

export function readPackAsync(folder, name) {
    return Archive.readAsync(packFile(folder, name));
}

export function finishPackJob(job) {
    let status = Archive.poll(job);

    if (status.state === 'running') {
        status = Archive.wait(job);
    }

    if (status.state !== 'done') {
        throw status.error || new Error('Read did not complete');
    }

    return status.result;
}

export function readPack(folder, name) {
    return finishPackJob(readPackAsync(folder, name));
}
