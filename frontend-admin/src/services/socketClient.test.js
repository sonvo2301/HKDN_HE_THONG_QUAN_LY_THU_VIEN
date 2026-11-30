import { describe, expect, it, vi } from 'vitest'
import socketClient from './socketClient'
import scanApi from './scanApi'

describe('socketClient and scanApi cross-communication', () => {
  it('dang ky va nhan su kien tren mot topic thanh cong', () => {
    const callback = vi.fn()
    const unsubscribe = socketClient.subscribe('/test/topic', callback)

    socketClient.publish('/test/topic', { message: 'hello' })
    expect(callback).toHaveBeenCalledWith({ message: 'hello' })

    unsubscribe()
    socketClient.publish('/test/topic', { message: 'world' })
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('scanApi.sendScanResult tu dong broadcast su kien SCAN_DATA_RECEIVED toi topic scan-station', async () => {
    const scanStationListener = vi.fn()
    const unsubscribe = socketClient.subscribe('/topic/scan-station', scanStationListener)

    await scanApi.sendScanResult('SCAN-TEST-01', 'RT-2026-001', 'RETURN_TICKET')

    expect(scanStationListener).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'SCAN_DATA_RECEIVED',
        sessionToken: 'SCAN-TEST-01',
        code: 'RT-2026-001',
        scanType: 'RETURN_TICKET'
      })
    )

    unsubscribe()
  })

  it('scanApi.pairDevice tu dong broadcast su kien DEVICE_PAIRED toi topic scan-station', async () => {
    const scanStationListener = vi.fn()
    const unsubscribe = socketClient.subscribe('/topic/scan-station', scanStationListener)

    await scanApi.pairDevice('SCAN-TEST-02', 'DEV-MOBILE-01', 'Samsung Galaxy')

    expect(scanStationListener).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'DEVICE_PAIRED',
        sessionToken: 'SCAN-TEST-02',
        deviceName: 'Samsung Galaxy'
      })
    )

    unsubscribe()
  })
})
