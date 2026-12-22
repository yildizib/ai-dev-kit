import { expect, test } from 'claude-code/testing'

const boardText = async ($: Parameters<Parameters<typeof test>[1]>[0], on: Parameters<Parameters<typeof test>[1]>[1]) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const out = await $.command.run({ command: 'board', args: '' } as never)
  return String((out as { text?: string }).text)
}

test('the board command answers in English by default', async ($, on) => {
  expect(await boardText($, on)).toBe('Tasks: 0 (in progress 0, blocked 0, completed 0)')
})

test('the board command answers in Turkish with the lang option', { options: { lang: 'tr' } }, async ($, on) => {
  expect(await boardText($, on)).toBe('Görevler: 0 (devam eden 0, engelli 0, tamamlanan 0)')
})

test('an unknown language falls back to English', { options: { lang: 'xx' } }, async ($, on) => {
  expect(await boardText($, on)).toBe('Tasks: 0 (in progress 0, blocked 0, completed 0)')
})
