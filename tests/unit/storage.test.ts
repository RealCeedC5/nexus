import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { _resetStorageForTests, deleteSave, getSaveJson, listSaves, putSave, type SaveMeta } from '../../src/features/persistence/storage';

const meta = (name: string, savedAt: string): SaveMeta => ({ name, savedAt, cityName: 'Test', day: 3, population: 120, balance: 1000, bytes: 10 });

describe('IndexedDB save storage', () => {
  beforeEach(async () => {
    _resetStorageForTests();
    for (const s of await listSaves()) await deleteSave(s.name);
  });

  it('stores, lists (newest first), reads and deletes saves', async () => {
    await putSave(meta('alpha', '2026-01-01T10:00:00Z'), '{"a":1}');
    await putSave(meta('beta', '2026-01-02T10:00:00Z'), '{"b":2}');
    const list = await listSaves();
    expect(list.map((s) => s.name)).toEqual(['beta', 'alpha']);
    expect(await getSaveJson('alpha')).toBe('{"a":1}');
    await deleteSave('alpha');
    expect((await listSaves()).map((s) => s.name)).toEqual(['beta']);
    expect(await getSaveJson('alpha')).toBeUndefined();
  });

  it('overwrites a save with the same name', async () => {
    await putSave(meta('slot', '2026-01-01T10:00:00Z'), '{"v":1}');
    await putSave(meta('slot', '2026-01-03T10:00:00Z'), '{"v":2}');
    expect(await listSaves()).toHaveLength(1);
    expect(await getSaveJson('slot')).toBe('{"v":2}');
  });
});
