import { expect, test } from 'claude-code/testing'

test('a stored rule masks the prompt, a pattern rule too', async ($, on) => {
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get((e as { key: string }).key) }))
  on('store.set', (_, e) => {
    const { key, value } = e as { key: string; value: unknown }
    store.set(key, value)
    return { value: { isSet: true, version: 1 } }
  })
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'mask', args: 'add ali veli -> MÜŞTERİ_1' } as never)
  await $.command.run({ command: 'mask', args: 'add /ABC-\\d+/ -> [PROJE]' } as never)

  const out = await $.prompt.submit({ text: 'Ali Veli ABC-42 mail a@b.co' } as never)
  expect(out.text).toBe('MÜŞTERİ_1 [PROJE] mail [MASKED:EMAIL]')
})

test('the pane lists a rule and takes a new one, on every surface', async ($, on) => {
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get((e as { key: string }).key) }))
  on('store.set', (_, e) => {
    const { key, value } = e as { key: string; value: unknown }
    store.set(key, value)
    return { value: { isSet: true, version: 1 } }
  })
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'mask',
      surface,
      component: 'Pane',
      requestId: 'mask',
      props: { title: 'Mask', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
    })
    expect(await ui.find({ type: 'Text', text: /No rules yet|→/ })).toBeDefined()
    const field = await ui.find({ type: 'Input' })
    expect(field).toBeDefined()
    await ui.input({ plugin: 'mask', key: String(field?.key), text: `Proje Atlas ${surface}` })
    expect(await ui.find({ type: 'Text', text: new RegExp(`Proje Atlas ${surface}`) })).toBeDefined()
    await ui.unmount()
  }
})

test('a file with sensitive data asks first; "Cancel" drops the prompt', async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'ali@firma.com 0532 123 45 67', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  let asked = ''
  // The dialog is AskUserQuestion's tool call; a dismissed one rejects, which counts as "no".
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    asked = JSON.stringify(e)
    return { deny: 'dismissed' }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'özetle @/tmp/rapor.xlsx' } as never)

  expect(asked).toContain('rapor.xlsx')
  expect(asked).toContain('1 EMAIL')
  expect('drop' in out).toBe(true)
})

test('with the local model on, people it finds are masked after the rules', { options: { llmModel: 'gemma4:e2b' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  llmMock(on, ['kemal aksoy'], '')
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'Koç kemal aksoy mail a@b.co' } as never)

  // PER only by default: the ORG span stays, the person and the e-mail go
  expect(out.text).toBe('Koç [MASKED:PERSON] mail [MASKED:EMAIL]')
})

// curl to Ollama answers with `people`; any other process (the file extractor) answers `text`.
const llmMock = (on: any, people: string[], text: string) => {
  on('process.run', (_: unknown, e: unknown) => {
    const argv = (e as { argv: string[] }).argv
    const out = argv[0] === 'curl'
      ? JSON.stringify({ message: { content: JSON.stringify({ items: people.map(text => ({ text, type: 'PERSON' })) }) } })
      : text
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

test('with the local model on, shell output is masked for people too', { options: { llmModel: 'gemma4:e2b' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  llmMock(on, ['Ahmet Yılmaz'], '')
  on('tool.call', () => ({ result: { stdout: 'Ahmet Yılmaz geldi', stderr: '' } }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.tool.call({ tool: 'Bash', command: 'echo hi' })

  expect((out as { result: { stdout: string } }).result.stdout).toBe('[MASKED:PERSON] geldi')
})

test('with the local model on, a file with only a name in it still asks first', { options: { llmModel: 'gemma4:e2b' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  llmMock(on, ['Ahmet Yılmaz'], 'Ahmet Yılmaz geldi')
  let asked = ''
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    asked = JSON.stringify(e)
    return { deny: 'dismissed' }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'bak @/tmp/liste.csv' } as never)

  expect(asked).toContain('1 PERSON')
  expect('drop' in out).toBe(true)
})

test('choosing "Mask and send" hands the model the masked text, never the original', async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'ali@firma.com 2 milyon tl', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const q = (e as { questions: { question: string }[] }).questions[0]?.question ?? ''
    return { result: { questions: (e as { questions: unknown[] }).questions, answers: { [q]: 'Mask and send' } } as never }
  })
  let seen = ''
  on('prompt.submit', (_, e) => {
    seen = JSON.stringify(e)
    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'bak @/tmp/liste.csv' } as never)

  expect(seen).toContain('[MASKED:EMAIL]')
  expect(seen).toContain('[MASKED:AMOUNT]')
  expect(seen).not.toContain('ali@firma.com')
})

test('the model gets the skill file plus the person\'s extra rules', { options: { llmModel: 'gemma4:e2b', llmGuide: 'Müşterilerimiz: Atlas Lojistik' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.read', () => ({ value: 'SKILL-METNI' }))
  let sent = ''
  on('process.run', (_, e) => {
    sent = JSON.stringify(e)
    const reply = { message: { content: JSON.stringify({ items: [{ text: 'Atlas Lojistik', type: 'CUSTOMER' }] }) } }
    return { value: { exitCode: 0, stdout: JSON.stringify(reply), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'Atlas Lojistik faturası' } as never)

  expect(sent).toContain('SKILL-METNI')
  expect(sent).toContain('Müşterilerimiz: Atlas Lojistik')
  expect(out.text).toBe('[MASKED:CUSTOMER] faturası')
})

// `reader`: what the OCR reader step does: 'none' (no tesseract / Vision: exit 4, the model may read the picture instead),
// or text (an OCR reader answered with it).
const pictureMock = (on: any, ocrText: string, reader: 'none' | string = 'none') => {
  on('process.run', (_: unknown, e: unknown) => {
    const raw = JSON.stringify(e)
    const argv = (e as { argv: string[] }).argv
    if (argv[0] === 'python3' && argv.includes('ocr')) {
      return { value: { exitCode: reader === 'none' ? 4 : 0, stdout: reader === 'none' ? '' : reader, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const out = argv[0] === 'curl'
      ? JSON.stringify({ message: { content: raw.includes('images') ? ocrText : JSON.stringify({ items: [] }) } })
      : 'QUJD' // base64 of the picture file
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

test('a picture with sensitive text asks first (vision model reads it)', { options: { llmModel: 'gemma4:e2b' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  pictureMock(on, 'Tel: 0532 123 45 67 ali@firma.com')
  let asked = ''
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    asked = JSON.stringify(e)
    return { deny: 'dismissed' }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'bu ekran görüntüsüne bak @/tmp/foto.png' } as never)

  expect(asked).toContain('foto.png')
  expect(asked).toContain('1 PHONE')
  expect(asked).toContain('cannot be masked') // a picture cannot be masked: only send as is or cancel
  expect('drop' in out).toBe(true)
})

test('a picture with nothing sensitive goes through without a question', { options: { llmModel: 'gemma4:e2b' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  pictureMock(on, 'Toplanti 12:30. Surum 2.1.352.')
  let asked = ''
  on('tool.call', { tool: 'AskUserQuestion' }, () => {
    asked = 'asked'
    return { deny: 'dismissed' }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'bak @/tmp/temiz.png' } as never)

  expect(asked).toBe('')
  expect('drop' in out).toBe(false)
})

test('without the local model a picture cannot be read, so it passes unchecked', async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  pictureMock(on, 'ali@firma.com')
  let asked = ''
  on('tool.call', { tool: 'AskUserQuestion' }, () => {
    asked = 'asked'
    return { deny: 'dismissed' }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'bak @/tmp/foto.png' } as never)

  expect(asked).toBe('')
})

test('invoice blocks, labelled names, addresses and ids are masked', async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const text = [
    'FATURA SAH?B?',
    '?brahim YILDIZ',
    'didim',
    'aydin, Aydin 09275',
    'VERG? B?LG?LER?',
    'Ad Soyad: Ali Veli size borç',
    'Adres: Atatürk Mah. 12. Sok. No 4 Kadıköy',
    'Nuh Kuyusu Cad. No: 219/4',
    'Abone no: 12345678',
    'kullanıcı adı: staj01',
    'Müşteri tarafında görüşme yapıldı.',
  ].join('\n')
  const out = await $.prompt.submit({ text } as never)
  expect(out.text).toBe(
    [
      'FATURA SAH?B?',
      '[MASKED:CONTACT]',
      'VERG? B?LG?LER?',
      'Ad Soyad: [MASKED:PERSON] size borç',
      'Adres: [MASKED:ADDRESS]',
      '[MASKED:ADDRESS]',
      'Abone no: [MASKED:ID]',
      'kullanıcı adı: [MASKED:USER]',
      'Müşteri tarafında görüşme yapıldı.',
    ].join('\n'),
  )
})

test('the Turkish language option localizes the question and its answers', { options: { lang: 'tr' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'ali@firma.com', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  let asked = ''
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    asked = JSON.stringify(e)
    return { deny: 'dismissed' }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'bak @/tmp/rapor.xlsx' } as never)
  expect(asked).toContain('Maskeli gönder')
  expect(asked).toContain('Vazgeç')
})

test('secret files are blocked in any case and by every shell word', async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', { tool: 'Read' }, () => ({ result: { content: 'x' } as never }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: 'ok', stderr: '' } as never }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const read = await $.tool.call({ tool: 'Read', file_path: '/proj/.ENV' } as never)
  expect(JSON.stringify(read)).toContain('secret file')
  const aws = await $.tool.call({ tool: 'Read', file_path: '/home/u/.aws/credentials' } as never)
  expect(JSON.stringify(aws)).toContain('secret file')
  const bash = await $.tool.call({ tool: 'Bash', command: 'cat ~/.npmrc | head -1' } as never)
  expect(JSON.stringify(bash)).toContain('secret file')
  const fine = await $.tool.call({ tool: 'Bash', command: 'ls -la' } as never)
  expect(JSON.stringify(fine)).not.toContain('secret file')
})

test('a symlink to a secret file and a Grep aimed at secrets are blocked', async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const cmd = (e as { argv?: string[] }).argv ?? []
    const target = cmd[0] === 'realpath' && cmd[1] === '/proj/notes.txt' ? '/home/u/.ssh/id_rsa' : (cmd[1] ?? '')
    return { value: { exitCode: 0, stdout: target + '\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', { tool: 'Read' }, () => ({ result: { content: 'x' } as never }))
  on('tool.call', { tool: 'Grep' }, () => ({ result: { content: 'x' } as never }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const link = await $.tool.call({ tool: 'Read', file_path: '/proj/notes.txt' } as never)
  expect(JSON.stringify(link)).toContain('secret file')
  const grepPath = await $.tool.call({ tool: 'Grep', pattern: 'x', path: '/proj/.env.local' } as never)
  expect(JSON.stringify(grepPath)).toContain('secret file')
  const grepGlob = await $.tool.call({ tool: 'Grep', pattern: 'x', path: '/proj', glob: '**/.env*' } as never)
  expect(JSON.stringify(grepGlob)).toContain('secret file')
  const fine = await $.tool.call({ tool: 'Grep', pattern: 'x', path: '/proj/src', glob: '*.ts' } as never)
  expect(JSON.stringify(fine)).not.toContain('secret file')
})

test('with the model configured but Ollama down, the user is warned and the rules still mask', { options: { llmModel: 'gemma4:e2b' } }, async ($, on) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 7, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))
    return { value: undefined }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'mail a@b.co' } as never)
  expect(toasts.join('\n')).toContain('Ollama is not running')
  expect(out.text).toBe('mail [MASKED:EMAIL]')
})

// Records the toasts and answers a scan with `exit` / `text` / a throw, for the files the tests mention.
const scanSetup = (on: any, run: (argv: string[]) => { exitCode: number; stdout: string } | 'throw', toasts: string[]) => {
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }))
  on('command.register', () => ({ value: { command: 'mask' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('ui.toast', (_: unknown, e: unknown) => {
    toasts.push(JSON.stringify(e))
    return { value: undefined }
  })
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('process.run', (_: unknown, e: unknown) => {
    const result = run((e as { argv: string[] }).argv)
    if (result === 'throw') throw new Error('spawn python3 ENOENT')
    return { value: { ...result, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
}

test('a picture is read by an OCR reader (tesseract, macOS Vision) when there is no local model', async ($, on) => {
  const toasts: string[] = []
  let asked = ''
  scanSetup(on, argv => (argv.includes('ocr') ? { exitCode: 0, stdout: 'Tel: 0532 123 45 67' } : { exitCode: 0, stdout: '' }), toasts)
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: unknown) => {
    asked = JSON.stringify(e)
    return { deny: 'dismissed' }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'bak @/tmp/foto.png' } as never)

  expect(asked).toContain('1 PHONE')
  expect('drop' in out).toBe(true)
})

test('no OCR reader and no model: the picture passes unchecked, and one notice says why', async ($, on) => {
  const toasts: string[] = []
  scanSetup(on, argv => ({ exitCode: argv.includes('ocr') ? 4 : 0, stdout: '' }), toasts)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'bak @/tmp/foto.png' } as never)
  await $.prompt.submit({ text: 'yine @/tmp/foto.png' } as never)

  const notices = toasts.filter(x => x.includes('foto.png'))
  expect(notices.length).toBe(1)
  expect(notices[0]).toContain('pictures: install tesseract')
})

test('no PDF reader: the PDF passes unchecked and the notice names the PDF reader', async ($, on) => {
  const toasts: string[] = []
  scanSetup(on, argv => ({ exitCode: argv.includes('path') ? 3 : 0, stdout: '' }), toasts)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'oku @/tmp/rapor.pdf' } as never)

  expect('drop' in out).toBe(false)
  expect(toasts.some(x => x.includes('rapor.pdf') && x.includes('install poppler'))).toBe(true)
})

test('no python3: a document passes unchecked with a notice, and the rules still mask the prompt', async ($, on) => {
  const toasts: string[] = []
  scanSetup(on, () => 'throw', toasts)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.prompt.submit({ text: 'oku @/tmp/liste.xlsx ve a@b.co' } as never)

  expect(out.text).toContain('[MASKED:EMAIL]')
  expect(toasts.some(x => x.includes('liste.xlsx') && x.includes('python3 is missing'))).toBe(true)
})

test('at session start one notice lists what cannot be scanned here', async ($, on) => {
  const toasts: string[] = []
  // the shell probe finds only python3: no PDF reader, no OCR reader
  scanSetup(on, argv => ({ exitCode: 0, stdout: argv[0] === 'sh' ? 'python3\n' : '' }), toasts)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const limited = toasts.filter(x => x.includes('limited mode'))
  expect(limited.length).toBe(1)
  expect(limited[0]).toContain('PDF')
  expect(limited[0]).toContain('pictures')
  expect(limited[0]).toContain('devkit doctor mask')
})

test('at session start nothing is said when every reader is there', async ($, on) => {
  const toasts: string[] = []
  scanSetup(on, argv => ({ exitCode: 0, stdout: argv[0] === 'sh' ? 'python3\npdftotext\ntesseract\n' : '' }), toasts)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(toasts.some(x => x.includes('limited mode'))).toBe(false)
})
