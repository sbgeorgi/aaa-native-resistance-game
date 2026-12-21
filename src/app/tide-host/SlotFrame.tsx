'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

function cloneStylesInto(targetDoc: Document) {
  const existingLinks = new Set<string>()
  targetDoc.head.querySelectorAll('link[rel="stylesheet"]').forEach((l) => {
    const href = (l as HTMLLinkElement).getAttribute('href')
    if (href) existingLinks.add(href)
  })
  const existingStyles = new Set<string>()
  targetDoc.head.querySelectorAll('style[data-tide-cloned="1"]').forEach((s) => {
    existingStyles.add(s.getAttribute('data-tide-sig') || '')
  })

  for (const node of Array.from(document.head.querySelectorAll('link[rel="stylesheet"], style'))) {
    if (node.tagName === 'LINK') {
      const link = node as HTMLLinkElement
      const href = link.getAttribute('href')
      if (!href || existingLinks.has(href)) continue
      const clone = targetDoc.createElement('link')
      clone.rel = 'stylesheet'
      clone.href = link.href
      if (link.crossOrigin) clone.crossOrigin = link.crossOrigin
      if (link.media) clone.media = link.media
      clone.setAttribute('data-tide-cloned', '1')
      targetDoc.head.appendChild(clone)
      existingLinks.add(href)
    } else if (node.tagName === 'STYLE') {
      const txt = node.textContent || ''
      const sig = `${txt.length}:${txt.slice(0, 64)}:${txt.slice(-64)}`
      if (!txt || existingStyles.has(sig)) continue
      const clone = targetDoc.createElement('style')
      clone.setAttribute('data-tide-cloned', '1')
      clone.setAttribute('data-tide-sig', sig)
      clone.textContent = txt
      targetDoc.head.appendChild(clone)
      existingStyles.add(sig)
    }
  }
}

export function SlotFrame({
  slot,
  width,
  height,
  scrollable,
  onIframe,
  children,
}: {
  slot: number
  width: number
  height: number
  scrollable: boolean
  onIframe: (iframe: HTMLIFrameElement | null) => void
  children: ReactNode
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null)
  const onIframeRef = useRef(onIframe)
  onIframeRef.current = onIframe

  useEffect(() => {
    const iframe = iframeRef.current
    if (!iframe) return
    const doc = iframe.contentDocument
    if (!doc) return

    const origin = window.location.origin
    doc.open()
    doc.write(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${origin}/"><style data-tide-base="1">html,body{margin:0;padding:0;background:#071516;color:#f3ece0;width:100%;height:100%;}#tide-slot-root{width:100%;min-height:100%;}</style></head><body><div id="tide-slot-root"></div></body></html>`,
    )
    doc.close()

    cloneStylesInto(doc)

    const mo = new MutationObserver(() => {
      if (iframe.contentDocument) cloneStylesInto(iframe.contentDocument)
    })
    mo.observe(document.head, { childList: true, subtree: true, characterData: true })

    const root = doc.getElementById('tide-slot-root')
    setMountNode(root)
    onIframeRef.current(iframe)

    return () => {
      mo.disconnect()
      setMountNode(null)
      onIframeRef.current(null)
    }
  }, [slot])

  useEffect(() => {
    const doc = iframeRef.current?.contentDocument
    if (!doc) return
    const html = doc.documentElement
    const body = doc.body
    const root = doc.getElementById('tide-slot-root')
    if (scrollable) {
      html.style.height = 'auto'
      html.style.minHeight = '100%'
      html.style.overflowX = 'hidden'
      html.style.overflowY = 'auto'
      body.style.height = 'auto'
      body.style.minHeight = '100%'
      body.style.overflowX = 'hidden'
      body.style.overflowY = 'auto'
      body.style.background = '#0b1214'
      if (root) {
        root.style.height = 'auto'
        root.style.minHeight = '100%'
      }
    } else {
      html.style.height = '100%'
      html.style.overflow = 'hidden'
      body.style.height = '100%'
      body.style.overflow = 'hidden'
      body.style.background = '#071516'
      if (root) {
        root.style.height = '100%'
        root.style.minHeight = '100%'
      }
    }
  }, [scrollable, mountNode])

  return (
    <>
      <iframe
        ref={iframeRef}
        title={`tide-slot-${slot}`}
        data-slot-frame={slot}
        className="tide-slot-frame"
        width={width}
        height={height}
        style={{
          width,
          height,
          border: 0,
          display: 'block',
          flex: 'none',
          background: '#040a0c',
        }}
      />
      {mountNode ? createPortal(children, mountNode) : null}
    </>
  )
}
