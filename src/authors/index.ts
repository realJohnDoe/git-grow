/** Which Authors are not people, by their whole name: part of one can be a person's, as in "Claude Paroz". */

const AGENTS = new Set(['Claude'])
/** The bots whose name does not end in `[bot]`. */
const BOTS = new Set(['Excalidraw Bot', 'Facebook Community Bot', 'ImgBotApp', 'django-bot', 'jade-bot'])

export const isAgent = (name: string) => AGENTS.has(name)

export const isPerson = (name: string) => !isAgent(name) && !name.endsWith('[bot]') && !BOTS.has(name)
