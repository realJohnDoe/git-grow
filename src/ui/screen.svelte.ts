import { isKeyboard, layoutFor, type Layout } from '../screen'

/** Until the on-screen keyboard has gone after its field lost the focus. */
const KEYBOARD_MS = 500

const sizeNow = () => ({ width: window.innerWidth, height: window.innerHeight })
const isTyping = () => document.activeElement?.matches('input[type=text]') ?? false

class Screen {
  private size = sizeNow()
  layout = $state<Layout>(layoutFor(this.size))

  constructor() {
    const update = () => {
      const size = sizeNow()
      if (isKeyboard(this.size, size, isTyping())) return
      this.size = size
      this.layout = layoutFor(size)
    }
    window.addEventListener('resize', update)
    // The window can have been made lower meanwhile without a keyboard.
    window.addEventListener('focusout', () => setTimeout(update, KEYBOARD_MS))
  }

  /** The lists are in a sheet pulled up over the tree. */
  get phone() {
    return this.layout === 'phone'
  }
  /** Room for both lists and for whole sentences. */
  get wide() {
    return this.layout === 'wide'
  }
}
export const screen = new Screen()
