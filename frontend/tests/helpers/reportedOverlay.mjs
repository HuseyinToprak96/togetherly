import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { iconsModule } from './icons.mjs'

const source = await readFile(new URL('../../src/components/ReportedOverlay.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from './Icons'", `from '${iconsModule}'`)
export const reportedOverlayModule = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
