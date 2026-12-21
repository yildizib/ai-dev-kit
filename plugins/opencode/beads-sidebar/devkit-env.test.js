import assert from "node:assert/strict"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { detectLang, devkitHome, readConfig, resolveTool, ToolNotFoundError } from "./devkit-env.js"

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "devkit-env-"))
  const bin = join(root, "bin")
  mkdirSync(bin)
  const tool = (dir, name, mode = 0o755) => {
    const path = join(dir, name)
    writeFileSync(path, "#!/bin/sh\n")
    chmodSync(path, mode)
    return path
  }
  return { root, bin, tool, done: () => rmSync(root, { recursive: true, force: true }) }
}

test("resolveTool prefers the env override, then the recorded path, then PATH", () => {
  const box = sandbox()
  try {
    const onPath = box.tool(box.bin, "demo")
    const recordedDir = join(box.root, "recorded")
    mkdirSync(recordedDir)
    const recorded = box.tool(recordedDir, "demo")
    const overrideDir = join(box.root, "override")
    mkdirSync(overrideDir)
    const override = box.tool(overrideDir, "demo")
    const base = { PATH: box.bin }
    assert.equal(resolveTool("demo", { env: base, config: {} }), onPath)
    assert.equal(resolveTool("demo", { env: base, config: { tools: { demo: recorded } } }), recorded)
    assert.equal(resolveTool("demo", { env: { ...base, DEVKIT_DEMO: override }, config: { tools: { demo: recorded } } }), override)
  } finally {
    box.done()
  }
})

test("resolveTool ignores recorded paths that are gone or not executable", () => {
  const box = sandbox()
  try {
    const onPath = box.tool(box.bin, "demo")
    const plain = box.tool(box.root, "demo", 0o644)
    const config = { tools: { demo: join(box.root, "missing") } }
    assert.equal(resolveTool("demo", { env: { PATH: box.bin }, config }), onPath)
    assert.equal(resolveTool("demo", { env: { PATH: box.bin, DEVKIT_DEMO: plain }, config: {} }), onPath)
  } finally {
    box.done()
  }
})

test("resolveTool throws ToolNotFoundError when nothing is usable", () => {
  const box = sandbox()
  try {
    assert.throws(
      () => resolveTool("nope", { env: { PATH: box.bin }, config: {} }),
      error => error instanceof ToolNotFoundError && error.code === "ERR_TOOL_NOT_FOUND" && error.tool === "nope",
    )
  } finally {
    box.done()
  }
})

test("detectLang order: DEVKIT_LANG, config, system locale, en", () => {
  const supported = ["en", "tr"]
  assert.equal(detectLang(supported, { env: { DEVKIT_LANG: "tr", LANG: "en_US.UTF-8" }, config: { lang: "en" } }), "tr")
  assert.equal(detectLang(supported, { env: { LANG: "en_US.UTF-8" }, config: { lang: "tr" } }), "tr")
  assert.equal(detectLang(supported, { env: { LANG: "tr_TR.UTF-8" }, config: {} }), "tr")
  assert.equal(detectLang(supported, { env: { LANG: "de_DE.UTF-8" }, config: {} }), "en")
  assert.equal(detectLang(supported, { env: {}, config: {} }), "en")
  assert.equal(detectLang(supported, { env: { DEVKIT_LANG: "xx", LANG: "tr_TR" }, config: {} }), "tr")
})

test("readConfig returns an empty object for a missing or invalid file", () => {
  const box = sandbox()
  try {
    assert.deepEqual(readConfig({ DEVKIT_HOME: join(box.root, "none"), XDG_CONFIG_HOME: box.root }), {})
    mkdirSync(join(box.root, "devkit"))
    writeFileSync(join(box.root, "devkit", "config.json"), "{ not json")
    assert.deepEqual(readConfig({ DEVKIT_HOME: join(box.root, "none"), XDG_CONFIG_HOME: box.root }), {})
    writeFileSync(join(box.root, "devkit", "config.json"), JSON.stringify({ lang: "tr", tools: { bd: "/x/bd" } }))
    assert.deepEqual(readConfig({ DEVKIT_HOME: join(box.root, "none"), XDG_CONFIG_HOME: box.root }), { lang: "tr", tools: { bd: "/x/bd" } })
  } finally {
    box.done()
  }
})

test("readConfig prefers <devkit home>/config.json and falls back to the legacy location", () => {
  const box = sandbox()
  try {
    const home = join(box.root, "home")
    mkdirSync(home)
    mkdirSync(join(box.root, "devkit"))
    writeFileSync(join(box.root, "devkit", "config.json"), JSON.stringify({ lang: "en" }))
    const env = { DEVKIT_HOME: home, XDG_CONFIG_HOME: box.root }
    assert.deepEqual(readConfig(env), { lang: "en" })
    writeFileSync(join(home, "config.json"), JSON.stringify({ lang: "tr", tools: { bd: "/x/bd" } }))
    assert.deepEqual(readConfig(env), { lang: "tr", tools: { bd: "/x/bd" } })
    assert.equal(devkitHome({ DEVKIT_HOME: "/custom" }), "/custom")
  } finally {
    box.done()
  }
})
