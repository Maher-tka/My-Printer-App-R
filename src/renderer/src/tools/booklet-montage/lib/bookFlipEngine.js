import { PageFlip } from 'page-flip/src/PageFlip'
import { HTMLPageCollection } from 'page-flip/src/Collection/HTMLPageCollection'
import { Flip } from 'page-flip/src/Flip/Flip'
import { HTMLRender } from 'page-flip/src/Render/HTMLRender'
import { HTMLUI } from 'page-flip/src/UI/HTMLUI'

// page-flip 2.0.7's default start() schedules frames forever, even after
// destroy(). Keep its HTML engine and own the frame lifetime per mounted book.
class BookRenderer extends HTMLRender {
  frame = null
  disposed = false

  requestDraw = () => {
    if (this.disposed || this.frame !== null) return
    this.frame = requestAnimationFrame(() => {
      this.frame = null
      // A frame's supplied timestamp can predate a turn started in that frame.
      this.render(performance.now())
      if (this.animation || this.app.getState() !== 'read') this.requestDraw()
    })
  }

  startAnimation(...args) {
    this.timer = performance.now()
    super.startAnimation(...args)
    this.requestDraw()
  }

  update() {
    super.update()
    this.requestDraw()
  }

  dispose() {
    this.disposed = true
    if (this.frame !== null) cancelAnimationFrame(this.frame)
  }
}

export function mountBook(host, width, height, onPageChange) {
  const book = new PageFlip(host, {
    width,
    height,
    usePortrait: false,
    startZIndex: 10,
    autoSize: false,
    maxShadowOpacity: 0.42,
    showCover: true,
    flippingTime: 760,
    swipeDistance: 14
  })
  const pages = Array.from(host.children)
  const settings = book.getSettings()
  const ui = new HTMLUI(host, book, settings, pages)
  const block = ui.getDistElement()
  const renderer = new BookRenderer(book, settings, block)
  book.ui = ui
  book.render = renderer
  book.flipController = new Flip(renderer, book)
  book.pages = new HTMLPageCollection(book, renderer, block, pages)
  book.on('changeState', renderer.requestDraw)
  book.on('flip', ({ data }) => {
    onPageChange(data)
    renderer.requestDraw()
  })
  function dispose() {
    renderer.dispose()
    book.off('flip')
    book.off('changeState')
    // Return React's nodes before removing the engine's wrappers and listeners.
    book.clear()
    ui.destroy()
  }
  try {
    book.pages.load()
    book.update()
    return { book, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
