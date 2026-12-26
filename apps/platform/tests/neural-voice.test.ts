import { describe, expect, it } from 'vitest'
import { localTtsUrl, selectChineseVoice } from '../src/adapters/speech/BrowserSpeechAdapter'

const voice = (name: string, lang: string, localService: boolean, isDefault = false) => ({ name, lang, localService, default: isDefault, voiceURI: name }) as SpeechSynthesisVoice

describe('coach voice selection', () => {
  it('prefers a natural (neural) Chinese voice over the old local voices', () => {
    const chosen = selectChineseVoice([
      voice('Microsoft Huihui - Chinese (Simplified, PRC)', 'zh-CN', true, true),
      voice('Microsoft Yunxi Online (Natural) - Chinese (Mainland)', 'zh-CN', false),
      voice('Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', 'zh-CN', false),
    ])
    expect(chosen?.name).toContain('Xiaoxiao')
  })

  it('uses the local neural voice service only on loopback, and only when it is configured', () => {
    expect(localTtsUrl({})).toBeNull()
    expect(localTtsUrl({ VITE_LOCAL_TTS_URL: 'off' })).toBeNull()
    expect(localTtsUrl({ VITE_LOCAL_TTS_URL: 'http://localhost:5000' })).toBe('http://localhost:5000')
    expect(localTtsUrl({ VITE_LOCAL_TTS_URL: 'https://tts.example.com' })).toBeNull()
  })
})
