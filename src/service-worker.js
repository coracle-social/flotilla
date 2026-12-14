self.addEventListener("install", event => {
  self.skipWaiting()
})

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim())
})

const openNotification = async ({id, path}) => {
  const [client] = await self.clients.matchAll({type: "window", includeUncontrolled: true})

  if (client) {
    client.postMessage({type: "notificationclick", id, path})
    await client.focus()
  } else {
    await self.clients.openWindow(path)
  }
}

// A notification shown through the registration reports its click here, not to the page that showed it.
self.addEventListener("notificationclick", event => {
  event.notification.close()
  event.waitUntil(openNotification(event.notification.data))
})
