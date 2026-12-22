import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('media errors do not expose technical details or expand the control dock', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { displayErrorMessage } = await server.ssrLoadModule('/src/lib/errorPresentation.ts')
    const { CallPanel, CameraPreviewDialog } = await server.ssrLoadModule('/src/components/CallPanel.tsx')
    const technical = "An unexpected error occurred invoking 'SetMedia' on the server. HubException: Mikrofon açılamadı."
    assert.equal(displayErrorMessage(technical), 'Bir hata oluştu.')
    assert.equal(displayErrorMessage('Mikrofon izni verilmedi veya mikrofon kullanılamıyor.'),
      'Mikrofon izni verilmedi veya mikrofon kullanılamıyor.')
    assert.equal(displayErrorMessage('TypeError: Failed to fetch'), 'Bir hata oluştu.')
    const call = {
      error: technical, mic: false, cam: false, streams: {}, localStream: null,
      previewOpen: false, clearError() {},
    }
    const dock = renderToStaticMarkup(React.createElement(CallPanel, {
      call, members: [], me: 'me', allowCamera: false, allowMicrophone: false,
    }))
    assert.doesNotMatch(dock, /unexpected error|HubException|Bir hata oluştu/)
    const preview = renderToStaticMarkup(React.createElement(CameraPreviewDialog, {
      call: { ...call, previewOpen: true, previewStream: null },
    }))
    assert.match(preview, /camera-preview-notice/)
    assert.match(preview, /Bir hata oluştu\./)
    assert.doesNotMatch(preview, /unexpected error|HubException/)
  } finally {
    await server.close()
  }
})
