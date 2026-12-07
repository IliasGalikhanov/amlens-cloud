import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readListState, toApiFilter, writeListState } from './filters.ts';

test('URL → filter state ignores junk', () => {
  assert.deepEqual(readListState(new URLSearchParams('status=blocked&iin=9001-0178-9827&page=3')),
    { status: 'blocked', iin: '900101789827', page: 3 });
  assert.deepEqual(readListState(new URLSearchParams('status=deleted&page=-2')), { status: '', iin: '', page: 1 });
});

test('state round-trips through the URL without defaults', () => {
  assert.equal(writeListState({ status: '', iin: '', page: 1 }).toString(), '');
  assert.equal(writeListState({ status: 'active', iin: '900101789827', page: 2 }).toString(), 'status=active&iin=900101789827&page=2');
});

test('only a full IIN is sent, pages become offsets', () => {
  assert.deepEqual(toApiFilter({ status: 'active', iin: '9001', page: 3 }),
    { status: 'active', holder_iin: undefined, limit: 50, offset: 100 });
  assert.equal(toApiFilter({ status: '', iin: '900101789827', page: 1 }).holder_iin, '900101789827');
  assert.equal(toApiFilter({ status: '', iin: '', page: 1 }).status, undefined);
});
