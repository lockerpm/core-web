import { WebService, StorageService } from '@lockerpm/client-service'

class WebStorageService implements StorageService {
  secureStorage: {
    [key: string]: any
  }

  constructor() {
    this.secureStorage = {}
  }

  get(key: string) {
    try {
      return Promise.resolve(JSON.parse(sessionStorage.getItem(key) || '') || null)
    } catch (error) {
      return Promise.resolve(null)
    }
  }
  set(key: string, data: any) {
    sessionStorage.setItem(key, JSON.stringify(data))
    return Promise.resolve()
  }
  delete(key: string) {
    sessionStorage.removeItem(key)
    return Promise.resolve()
  }

  getSecure(key: string) {
    try {
      return Promise.resolve(JSON.parse(sessionStorage.getItem(`secure___${key}`) || '') || null)
    } catch (error) {
      return Promise.resolve(null)
    }
  }
  setSecure(key: string, data: any) {
    sessionStorage.setItem(`secure___${key}`, JSON.stringify(data))
    return Promise.resolve()
  }
  deleteSecure(key: string) {
    sessionStorage.removeItem(`secure___${key}`)
    return Promise.resolve()
  }
}

const webStorageService = new WebStorageService()

// Cloudflare Access (staging) service token, the same one request.js sends on app API calls.
// Only set when both values are configured, so production sends no extra headers.
const cfAccessClientId = process.env.REACT_APP_CF_ACCESS_CLIENT_ID
const cfAccessClientSecret = process.env.REACT_APP_CF_ACCESS_CLIENT_SECRET
const apiHeaders: { [key: string]: string } =
  cfAccessClientId && cfAccessClientSecret
    ? {
        'CF-Access-Client-Id': cfAccessClientId,
        'CF-Access-Client-Secret': cfAccessClientSecret,
      }
    : {}

const service = new WebService({
  storageService: webStorageService,
  logLevel: 1,
  baseApiUrl: `${process.env.REACT_APP_API_URL}/v3`,
  clientType: 'web',
  domain: window.location.hostname,
  apiHeaders,
})

export { service }
