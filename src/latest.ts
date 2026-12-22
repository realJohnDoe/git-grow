/** `make`, keeping its last answer for when it is asked the same again. */
export function latest<A extends (string | number | undefined)[], T>(make: (...args: A) => T): (...args: A) => T {
  let memo: { args: A; value: T } | undefined
  return (...args) => {
    if (!memo || args.some((a, i) => a !== memo!.args[i])) memo = { args, value: make(...args) }
    return memo.value
  }
}
