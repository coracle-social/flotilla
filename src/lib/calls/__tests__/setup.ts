import {afterEach, beforeEach, vi} from "vitest"
import {FakePeerConnection, FakeStream} from "@lib/calls/__tests__/fakes"

beforeEach(() => {
  // setImmediate stays real, so a test can wait for every pending promise to settle
  vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout", "Date"]})
  vi.stubGlobal("RTCPeerConnection", FakePeerConnection)
  vi.stubGlobal("MediaStream", FakeStream)
  FakePeerConnection.instances = []
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
