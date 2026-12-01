import assert from 'node:assert/strict'
import test from 'node:test'
import { avatarCategories, avatarOptions, defaultAvatar, getAvatarUrl, getLegacyAvatar, isAvatar } from './avatars.ts'

test('MAXAKA avatar catalogue', async (suite) => {
  await suite.test('provides non-empty categories and a unique overall picker', () => {
    assert.ok(avatarCategories.length >= 3)
    assert.ok(avatarCategories.every((category) => category.avatars.length > 0))
    assert.equal(new Set(avatarOptions.map(({ id }) => id)).size, avatarOptions.length)
    assert.ok(avatarOptions.length >= 36)
  })

  await suite.test('includes a valid default and rejects unknown avatar IDs', () => {
    assert.ok(isAvatar(defaultAvatar))
    assert.equal(avatarCategories.find((category) => category.id === 'pessoas')?.avatars.some(({ id }) => id === defaultAvatar), true)
    assert.ok(isAvatar('maxaka-36'))
    assert.ok(!isAvatar('not-an-avatar'))
  })

  await suite.test('maps every current avatar to a distinct legacy server avatar', () => {
    const legacy = avatarOptions.map(({ id }) => getLegacyAvatar(id))
    assert.ok(legacy.every(Boolean))
    assert.equal(new Set(legacy).size, avatarOptions.length)
    for (const { id } of avatarOptions) {
      const legacyAvatar = getLegacyAvatar(id)
      assert.ok(legacyAvatar)
      assert.equal(getAvatarUrl(legacyAvatar), getAvatarUrl(id))
    }
    assert.equal(getLegacyAvatar('not-an-avatar'), undefined)
    assert.equal(getAvatarUrl('not-an-avatar'), null)
  })
})
