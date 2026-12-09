import { defineConfig } from 'vitest/config';

// Loaded by `ng test` (runnerConfig in angular.json) on top of the configuration Angular makes.
//
// Node 25 and later have a localStorage of their own (Web Storage): without --localstorage-file it is undefined, and
// it hides the one jsdom provides, so any spec that reaches localStorage fails. The test workers run without it.
const nodeMajor = Number(process.versions.node.split('.')[0]);

export default defineConfig({
  test: {
    execArgv: nodeMajor >= 25 ? ['--no-experimental-webstorage'] : [],
  },
});
