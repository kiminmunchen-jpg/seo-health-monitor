// Runs a Code-node script outside n8n the way n8n would: with $input, $('Node'), this.helpers,
// and without the URL class (the n8n sandbox doesn't have it). "// @include lib/x.js" lines are
// expanded exactly as the build script does.
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');

function expand(file) {
  return fs.readFileSync(path.join(SRC, file), 'utf8')
    .replace(/^\/\/ @include (\S+)\s*$/m, (_, inc) => fs.readFileSync(path.join(SRC, inc), 'utf8'));
}

function createRunner() {
  const outputs = {};
  const run = async (file, nodeName, inputItems, { helpers = {}, code } = {}) => {
    const source = code ?? expand(file);
    const $input = { all: () => inputItems, first: () => inputItems[0] };
    const $ = name => {
      if (!outputs[name]) {
        const fail = () => { throw new Error(`Node "${name}" hasn't been executed`); };
        return { isExecuted: false, all: fail, first: fail };
      }
      return { isExecuted: true, all: () => outputs[name], first: () => outputs[name][0] };
    };
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const fn = new AsyncFunction('$input', '$', 'URL', source);
    const result = await fn.call({ helpers }, $input, $, undefined);
    outputs[nodeName] = result;
    return result;
  };
  return { run, outputs };
}

// A fake web for helpers.httpRequest: { url: { status, headers, body } }, anything else is a 404
function fakeWeb(pages, log = []) {
  return {
    httpRequest: async options => {
      log.push(options.url);
      const page = pages[options.url];
      if (page && page.throws) throw new Error(page.throws);
      const res = page || { status: 404, headers: {}, body: 'Not found' };
      return { statusCode: res.status, headers: res.headers || {}, body: res.body ?? '' };
    },
  };
}

module.exports = { expand, createRunner, fakeWeb };
