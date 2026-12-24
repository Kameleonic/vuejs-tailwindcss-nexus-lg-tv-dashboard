// Loaded before every gateway test file. A gateway started without its own data folders looks in the
// home folder, so point that at an empty one: tests must never read this household's real data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
