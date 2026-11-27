const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = readFileSync(path.join(__dirname, '../gmail-reception/Code.gs'), 'utf8');
const event = { gmail: { accessToken: 'test', messageId: 'abc' } };

function attachment(name, size, inline) {
  return { getName: () => name, getSize: () => size, inline };
}

function scan(files) {
  const choices = [];
  // CardService builders are fluent. Capture the checkbox items shown by intake.
  const builder = new Proxy({}, {
    get(_, key) {
      if (key === 'addItem') return (...args) => { choices.push(args); return builder; };
      if (key === 'SelectionInputType') return { CHECK_BOX: 'CHECK_BOX' };
      return () => builder;
    }
  });
  const message = {
    getAttachments({ includeInlineImages = true, includeAttachments = true } = {}) {
      return files.filter(file => file.inline ? includeInlineImages : includeAttachments);
    }
  };
  const context = { CardService: builder, GmailApp: {
    setCurrentMessageAccessToken() {},
    getMessageById: () => message
  } };
  vm.runInNewContext(script, context);
  context.intake(event);
  return { choices, select: slots => context.selected(event, { message: 'abc', slots }) };
}

test('offers both inline PNGs in the current message and resolves the selected file', () => {
  const first = attachment('image1.png', 2284886, true);
  const second = attachment('image3.png', 3594236, true);
  const { choices, select } = scan([first, second]);
  assert.deepEqual(choices, [['image1.png', '0', false], ['image3.png', '1', false]]);
  assert.equal(select('1')[0].file, second);
});

test('preserves existing regular attachment slots when inline images precede them', () => {
  const image = attachment('photo.jpg', 1200, true);
  const pdf = attachment('art.pdf', 2000, false);
  const { choices, select } = scan([image, attachment('notes.txt', 10, false), pdf]);
  assert.deepEqual(choices, [['art.pdf', '1', false], ['photo.jpg', '2', false]]);
  assert.equal(select('1')[0].file, pdf);
  assert.equal(select('2')[0].file, image);
});

test('offers large images and lets a mixed selection exceed the stored size before compression', () => {
  const mib = 1024 * 1024;
  const pdf = attachment('proof.pdf', mib, false);
  const png = attachment('art.png', 9 * mib, true);
  const { choices, select } = scan([pdf, png]);
  assert.equal(choices.length, 2);
  assert.equal(select('0,1')[1].file, png);
  const excessive = scan([attachment('art.jpg', 30 * mib, false), attachment('back.png', 20 * mib, false)]);
  assert.throws(() => excessive.select('0,1'), /48/);
});

test('offers oversized PDF artwork for thumbnail conversion', () => {
  const pdf = attachment('large.pdf', 14 * 1024 * 1024, false);
  const { choices, select } = scan([pdf]);
  assert.deepEqual(choices, [['large.pdf', '0', false]]);
  assert.equal(select('0')[0].file, pdf);
});
