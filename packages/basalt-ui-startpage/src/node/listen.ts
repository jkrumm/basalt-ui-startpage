/** Where the server listens when nothing says otherwise: it reads this and the command line asks there. */
export const DEFAULT_HOST = '127.0.0.1'
export const DEFAULT_PORT = 7750

/** A host that only this machine reaches, written without brackets. */
export const LOOPBACK = /^(localhost|::1|127(\.\d{1,3}){3})$/
