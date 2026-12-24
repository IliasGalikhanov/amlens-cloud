import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matching, readListState, writeListState } from './filters.ts';

test('URL → filter state ignores junk', () => {
  assert.deepEqual(readListState(new URLSearchParams('status=blocked&q=ким&page=3')), { status: 'blocked', search: 'ким', page: 3 });
  assert.deepEqual(readListState(new URLSearchParams('status=deleted&page=-2')), { status: '', search: '', page: 1 });
});

test('state round-trips through the URL without defaults', () => {
  assert.equal(writeListState({ status: '', search: '', page: 1 }).toString(), '');
  assert.equal(writeListState({ status: 'active', search: '9001', page: 2 }).toString(), 'status=active&q=9001&page=2');
});

test('search by name in any order, by number with spaces and by IIN', () => {
  const accounts = [
    { id: '1', holder_name: 'Жанна Ким', number: 'AF771346135072062442', holder_iin: '900101712373', status: 'active' },
    { id: '2', holder_name: 'Сергей Ли', number: 'AF770261331087162242', holder_iin: '900101712303', status: 'blocked' },
  ];
  const find = (search, status = '') => matching(accounts, { search, status }).map((a) => a.id);
  assert.deepEqual(find(''), ['1', '2']);
  assert.deepEqual(find('ким жан'), ['1']);
  assert.deepEqual(find('AF77 0261'), ['2']);
  assert.deepEqual(find('712373'), ['1']);
  assert.deepEqual(find('', 'blocked'), ['2']);
  assert.deepEqual(find('нет такого'), []);
});
