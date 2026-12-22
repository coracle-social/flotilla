# Flotilla user stories

The catalog e2e specs are written from. Each story is a slice of behavior a
person can observe in the running app. Specs reference stories by stable
id (`US-042`), so numbers are never reused or renumbered.

A story is behavior someone can describe without reading the css: what a button
does, what a feed contains, what a notification says. A layout threshold, a
padding, a color or a wording is not one, and a change that only moves one
belongs in the acceptance text of the story it sits under rather than in a story
of its own. Nothing in CI runs this suite, so every spec is a cost paid by hand
forever.

**Personas** come from `e2e/harness/keys.ts`, which defines four deterministic
identities:

- **alice**, **bob**, **carol** — ordinary members. Multi-user stories give each
  their own browser context against the same relay, so one genuinely observes
  another's writes over the wire.
- **admin** — the relay's owner, so every NIP-86 method comes back for them and
  every space, room, event and directory management control is unlocked. A
  member the relay answers with fewer methods gets fewer controls (US-127).

The test architecture is described in `e2e/ARCHITECTURE.md`: real caravel relays in
docker, with every socket and http request terminated in the test process.
Services with a mock seam are mocked per scenario. Features that live past a
boundary with no seam are listed under "Out of scope" below.

## Onboarding & authentication

### US-001 — Sign-in gate for logged-out visitors

As a first-time visitor, I want a clear log-in-or-sign-up screen wherever I
land, so that I know an identity is required before I can use anything.

Acceptance:

- Visiting any url while logged out shows a "Welcome" modal offering "Log in"
  and "Create an account", with links to the terms of service and privacy
  policy.
- The modal cannot be dismissed with escape or by clicking outside it.
- Each button opens its respective flow.

### US-002 — Sign up by generating a new key

As a new user with no nostr identity, I want to create a profile and generate a
key in the app, so that I can start participating without an external tool.

Acceptance:

- Entering a display name advances directly to the completion step without showing
  the key-backup modal.
- Finishing the flow logs the new user in, dismisses the dialog, and lands on
  the dashboard with the platform's default space visible.
- The dashboard shows a pending "Back Up Your Key" health check until the existing
  backup flow completes successfully; leaving the modal keeps the check pending.
- Reloading preserves both the pending reminder and a completed backup.
- Applying all recommendations first lists the relay changes, and leaving that
  review changes nothing. Confirming it opens the backup flow alongside the relay fixes.
- The "Back Up Your Key" check opens the backup flow directly, since it has nothing
  to review.
- Choosing the encrypted download requires a password of at least 12 characters
  and produces a file containing an ncryptsec rather than a plain nsec.
- The display name entered during signup appears on the new user's own profile.

### US-003 — Log in with an existing private key

As a returning user holding my own key, I want to paste it to log in, so that I
don't need an extension or signer app.

Acceptance:

- Pasting alice's nsec logs her in as her own pubkey; pasting the equivalent
  64-character hex key behaves identically.
- The key login is offered whether or not an extension or signer app is present.
- Pasting an ncryptsec reveals a password field: the correct password logs in, a
  wrong one shows an error and stays logged out.
- Text that is not a valid key leaves the submit button disabled.
- Logging in with an existing private key does not enable the "Back Up Your Key" health check.
- bob logging in with his own key in a separate context sees his own identity,
  not alice's.

### US-004 — Log in with a browser extension

As a user with a NIP-07 extension, I want to log in with one click, so that my
key never reaches the app.

Acceptance:

- With a NIP-07 provider present, the log-in screen offers "Log in with
  Extension".
- Clicking it logs the user in as the pubkey the extension returns, without ever
  displaying a private key.
- With no provider present, the button is absent.

### US-005 — Log in with a remote signer

As a security-conscious user, I want to connect a remote signer by pasting a
bunker link, so that my key stays on another device.

Acceptance:

- A bunker link with no signer pubkey is rejected with an "invalid bunker link"
  message and no connection attempt.
- A bunker link carrying no relays is rejected with a message naming that as the
  reason.
- Switching to "Log in with a QR code instead" shows a connection code view, and
  "Go back" returns to the link input.

### US-006 — Stay logged in, and log out deliberately

As a logged-in user, I want the app to remember me across reloads and to confirm
before logging out, so that I neither re-authenticate constantly nor lose local
data by accident.

Acceptance:

- After logging in and reloading, alice is still logged in and the sign-in gate
  does not reappear; her spaces and settings are still hers.
- "Log Out" opens a confirmation warning that the local database will be
  cleared, and "Go back" leaves her logged in.
- Confirming clears her session and returns her to the sign-in gate.

### US-007 — Inspect your keys and signer status

As a logged-in user, I want to see my keys and how my signer is behaving, so
that I can back up my identity and tell whether requests are succeeding.

Acceptance:

- Settings › Profile shows alice's npub in a read-only field whose copy button
  puts it on the clipboard.
- A session logged in with a raw key also shows a masked nsec field with its own
  copy button; an extension or remote-signer session shows no private key at
  all.
- A signer status card names the login method and reports "Ok", and its
  succeeded-request count increases after an action that requires a signature.

### US-008 — Delete your nostr account

As a user leaving the network, I want a guarded way to delete my account
everywhere, so that I can't do it by accident and I understand it is final.

Acceptance:

- Settings › Profile › Advanced › "Delete your profile" opens a dialog whose
  submit stays disabled until the exact confirmation phrase is typed.
- Confirming shows a progress indicator while deletion requests publish, then
  logs alice out and returns her to the sign-in gate.
- bob viewing alice's profile afterward sees her name blanked out.

### US-194 — Keep a larger text size from the first paint of a restart

As alice, who reads with a larger font size, I want a restart to draw text at my
size from the start, so that the screen doesn't jump between sizes as it opens.

Acceptance:

- With the font size at 1.3 and saved, a reload never sets the document's font
  size to anything but 1.3, from the first script that runs to after the app
  has settled.

### US-195 — See an error when the app can't load

As alice, I want a start that fails to show me that it failed, so that I am not
left watching the logo pulse forever.

Acceptance:

- When a module the root layout needs fails to load, the splash goes away rather
  than covering the page.

### US-196 — Keep working after coming back with Back

As alice, I want the app to keep reading and saving after I leave it for another
page in the same tab and press Back, so that the restored page isn't a dead one.

Acceptance:

- After the page is hidden into the back/forward cache and shown again, a
  message she sends appears and reaches her local database.

## Spaces

### US-009 — Browse and search spaces, and reorder your own

As alice, I want to find new spaces and keep the ones I'm in in the order I
want, so that I can discover communities and get where I'm going.

Acceptance:

- `/spaces` lists the spaces alice hasn't joined, under "Browse Spaces". The
  ones she has are in the sidebar rail, all of them, and the rail scrolls.
- Typing a term filters the list live, matching name, url, or description.
- Each card says how membership works when the relay states it: Paid with its
  price, Open / Anyone can join, Public / Anyone can post, or Restricted / Only
  members can post. A relay that states nothing gets no label.
- Clicking a space she hasn't joined opens a join prompt; a space in the rail
  opens.
- Dragging a space above another in the rail, with a mouse or a finger, reorders
  the list immediately, and the order survives a reload.

### US-010 — Join a space from an invite link

As alice, I want to paste an invite link or relay url to join a space, so that I
can start participating without already being a member.

Acceptance:

- "Add Space" › "Join a space" accepts a valid invite link and shows a preview
  of the space before she confirms.
- Confirming joins the space, shows a welcome message, and takes her into it.
- An unparseable link leaves the join button disabled and shows no preview.
- Navigating directly to the url of a space she hasn't joined opens the same
  join prompt automatically, and going back leaves her un-joined.
- That prompt stays up once the space has finished opening, however slowly the
  page it opens on arrives.

### US-011 — Request access when a space turns you away

As alice, I want a way forward when a space refuses my join, so that a code or
an appeal can still get me in.

Acceptance:

- A space that requires an invite code shows a "Request Access" state instead of
  joining her; a correct code grants access and an incorrect one shows an error
  without joining her.
- After a refused join, the space's card on `/spaces` says Invite only / Needs
  an invite code for the rest of the session.
- When admin has banned bob and he revisits a space he belongs to, he sees an
  access-error modal quoting the relay's reason.
- From that modal bob can leave the space, which removes it from his list, or
  open the same invite-code request flow.

### US-012 — Decide whether to trust an unsigned space

As alice, I want a warning before using a space whose operator can forge
messages, so that I can decide whether it is safe.

Acceptance:

- Opening a space that publishes no signatures shows a "Do you trust this
  space?" prompt before she can use it.
- Trusting it dismisses the prompt and lets her continue.
- Declining removes the space from her joined spaces and returns her home.

### US-013 — Follow a space that has moved

As alice, I want to be told when a space changes address, so that I keep talking
to the right relay.

Acceptance:

- A relay reporting a new address shows a "This space has moved" modal naming
  both addresses.
- Confirming updates her space list to the new url and takes her there.
- "Not now" leaves her on the old address.

### US-014 — Leave a space

As bob, I want to leave a space I've lost interest in, so that it stops
cluttering my list.

Acceptance:

- "Leave Space" from the space menu asks for confirmation.
- Confirming removes the space from `/spaces` and returns him to the home
  screen.
- He can rejoin later from search or an invite link.

### US-015 — View a space's details

As carol, I want to read a space's public information, so that I can size it up
before or after joining.

Acceptance:

- The About page shows the space's icon, name, url, description, and any
  terms-of-service or privacy-policy links.
- The member directory follows, with its search, map, and invite controls.
- The space menu's "Connection status" dialog shows the administrator, contact,
  software, and version when the relay reports them, and auth-required,
  payment-required, or proof-of-work warnings when they apply.

### US-017 — Search across a space

As alice, I want to search a whole space at once, so that I can find something
when I don't remember which room it was in.

Acceptance:

- Typing a term returns matches from more than one room, grouped into Last 24
  Hours / Last 7 Days / Older, each labeled with the room it came from.
- Clicking a result navigates into that room at the matching message.
- A term with no matches shows a "No results found" state.

### US-193 — Open a closed or paid space without asking it for content

As alice, I want a space that won't serve me to be asked only what it will
answer, so that opening it doesn't fill the connection with refused requests.

Acceptance:

- Opening by url a space that refuses reads to non-members shows its join
  prompt, and in the seconds after, the client asks it for no messages, threads,
  reactions or other content.
- Opening a paid space shows the "Paid space" gate, and the client asks it for
  no content either.

## Rooms & chat

### US-018 — Send and receive a room message in real time

As alice, I want to send a message and have bob see it appear live, so that we
can actually hold a conversation.

Acceptance:

- Typing in the composer and pressing Enter sends the message, clears the
  composer, and shows it at the bottom of the timeline with alice's name,
  avatar, and timestamp.
- Shift+Enter inserts a newline instead of sending, and Cmd/Ctrl+Enter sends
  from mid-line.
- bob, already viewing the same room in his own session, sees the message appear
  without reloading.

### US-118 — Messages sent in the same second are in one order for everyone

As alice, I want a room to read the same way for me as it does for bob, so that
we can refer to what was said without first agreeing on what order it was in.

Acceptance:

- Five messages sharing one timestamp are shown in ascending event id order,
  whatever order they reached the client in.

### US-019 — Join and leave a room

As bob, I want to join a room's member list and leave it later, so that it shows
up among my rooms only while I care about it.

Acceptance:

- Clicking "Join Room" moves the room under "Your Rooms" in his sidebar.
- Other members see a centered "<name> joined the room" line in the timeline,
  linking to his profile.
- "Leave member list" from the room menu confirms with a toast and the room is
  no longer marked as joined.

### US-020 — Create, edit, and delete a room

As admin, I want to add a room, adjust its settings later, and remove it when
it's done, so that the space's structure matches how people actually use it.

Acceptance:

- Creating a room with a name and description navigates admin into it and lists
  it under "Your Rooms".
- Editing the room's name and toggling "Only allow members to read messages"
  updates the header and sidebar, and the detail panel shows a "Private" badge;
  reopening the edit form shows the toggles as saved.
- Deleting the room after confirming returns admin to the space's default view
  and removes it from the sidebar.
- bob sees neither "Edit Room" nor "Delete Room" in the room's detail menu.

### US-121 — Land somewhere after deleting the room you are in

As admin, I want deleting the room I am reading to put me on a page of the
space, so that I am not stranded on a screen with nothing on it.

Acceptance:

- Confirming the deletion leaves admin on a page below the space root, with the
  space's remaining rooms listed beside it.
- Entering the space again from the rail lands on a page, rather than returning
  to the room that was deleted or to the empty root.

### US-021 — Request access to a private room and get approved

As carol, I want to ask to join a closed room and be let in, so that I can read
and post there.

Acceptance:

- Opening the private room shows a "not a member" message instead of history,
  with an "Ask to Join" button.
- After she requests access, her button shows a pending state.
- Once admin accepts the request, carol can read the room's messages and send
  her own.

### US-022 — Bring people into a room

As admin, I want to invite people to a specific room or add them directly, so
that I can populate a closed room without waiting on requests.

Acceptance:

- "Invite members" shows a QR code and a copyable invite url; copying confirms,
  and opening that link as carol lands her in the right space and room with a
  join option.
- The room's member list shows every current member; searching for and adding
  someone shows a success toast and lists them, and adding a person who isn't a
  space member offers to add them to the space too.
- Removing a member after confirming takes them off the list.
- bob viewing the same member list sees no "Add members" control.

### US-023 — Reply to a message

As bob, I want to reply to alice's message directly, so that my response is
clearly attached to what she said.

Acceptance:

- Clicking reply shows a "Replying to alice" banner quoting her message above
  the composer.
- Sending posts a reply that renders her original as a quote above it for
  everyone in the room, and editing it keeps the reply.
- Dismissing the banner with its close button or Escape clears the reply without
  sending.

### US-024 — Edit or delete a message you sent

As alice, I want to fix or retract a message I just sent, so that the room shows
what I meant.

Acceptance:

- Alice's own recent message offers edit and delete; bob's message offers her
  neither.
- Editing pre-fills the composer with an "Editing message" banner, and
  submitting replaces the text in place, at its original position, for bob as
  well.
- Pressing the up arrow in an empty composer opens her most recent editable
  message; closing the banner cancels without changing anything.
- Deleting after confirming removes the message from both alice's and bob's view
  of the room.

### US-025 — React to a message

As carol, I want to react with an emoji, so that I can respond without writing a
message.

Acceptance:

- The quick reaction button opens an emoji picker, and choosing one adds a
  reaction pill under the message for everyone in the room.
- When bob and carol react with the same emoji it shows as one pill with a count
  of 2.
- Hovering that pill names everyone who reacted.
- Clicking her own reaction again removes it.
- On a narrow viewport, tapping a pill she hasn't joined shows the list of
  reactors instead of adding her own.

### US-026 — Pin a message and browse pins

As admin, I want to pin key messages, so that important information stays
findable.

Acceptance:

- "Pin Message" confirms with a toast and raises a pinned banner at the top of
  the room showing the message.
- "View all pinned" lists the message with a working "Jump to message".
- Unpinning from that list removes both the entry and the banner.
- A message taller than the banner scrolls inside it, with the pinned author
  and the banner's own buttons still in place.

### US-027 — Find a past message and jump to it

As a room member, I want to search a room and follow message links, so that I
can get back to something without scrolling.

Acceptance:

- Room search returns matching messages grouped into Last 24 Hours / Last 7 Days
  / Older, and a term with no matches shows "No results found".
- Clicking a result closes search and scrolls the timeline to the message,
  highlighted in view.
- Opening a permalink url for a specific message lands on that message directly,
  and in a room short enough that the window opening with it reaches the present,
  there is nothing left to jump back to and no control.

### US-027a — Follow a link to a recent message

As someone opening a push notification, I want the room to behave as though I
had scrolled to the bottom, so that I am not offered a way back to where I
already am.

Acceptance:

- A permalink to a message near the newest end lands with the room's last
  message on screen and no "jump to newest" control, even when other events were
  published after the one linked to.

### US-027b — Jump to the unread divider from a permalink

As someone opening a push notification, I want the "New Messages" control to
take me to where my unread messages start, so that I can read what I missed.

Acceptance:

- Landing on a permalink and then asking for new messages scrolls to the unread
  divider, and does not return to the message the permalink landed on.

### US-028 — Share a message somewhere else

As alice, I want to forward a message into another room in the same space, so
that I can pass it along without retyping it.

Acceptance:

- "Share Message" on a message inside a space opens a picker of that space's
  rooms.
- The picker also offers a link to the message, which copies to the clipboard
  and opens the room scrolled to it.
- Choosing a destination navigates there with the composer pre-filled with a
  quote of the shared message.
- Sending posts the quoted message in the destination, visible to bob there.

### US-119 — Have a message read out loud

As alice, I want a message read to me, so that I can take in what was said
without looking at the screen.

Acceptance:

- "Read Out Loud" with no speech service set up asks for one, the same prompt
  dictation uses, and saving it reads the message that was asked for. The prompt says that the message's text goes to the service, including in a direct message, and saving it counts as agreeing to that.
- A player sits at the bottom of the app naming whose message is being read,
  and closing it stops a read whose audio is still in flight.
- A quote, a mention or a url in the message is named rather than spelled out.
- The player starts on its own, pauses, scrubs, and closes, and closing it takes
  it away.
- Read Out Loud is in a room message's menu and a direct message's, and only for a message with text, not for a file or a voice note.
- A message that is nothing but a quote reads the post it is drawn as, under that post's author, rather than "another message".
- A service set up in Content Settings instead warns, by name, before the first read on a device that the message's text goes to it. Going back reads nothing, and continuing doesn't warn again until the service changes.

### US-115 — Connect a wallet while sending a zap

As alice, I want to connect a wallet from the zap dialog and go on zapping, so
that reaching for one mid-zap is not a dead end.

Acceptance:

- Zapping a message from someone with a lightning address offers "Create
  invoice" and a prompt to connect a wallet.
- Connecting one over WebLN reports success and closes only the wallet dialog.
- The zap dialog behind it drops the prompt, offers "Send Zap" instead, and
  still holds the amount that was typed before the detour.

### US-190 — Read a quiet room from the cache while its relay is down

As alice, I want a room I have read before to show what it held when its relay
stops answering, so that a quiet week doesn't make the room look empty.

Acceptance:

- A message ten days old, read once while the relay answered, is still shown
  after a reload with the relay silent.

### US-191 — Change or remove a room's icon and keep the rest of the room

As admin, I want to replace or remove a room's icon without touching anything
else about it, so that a new picture doesn't cost the room its name or settings.

Acceptance:

- Replacing the icon with a linked image sends the new picture without the old
  one's size and blurhash, and the relay's metadata names the new picture alone.
- Removing the icon clears the relay's picture.
- After each edit the room keeps its name, description, and its closed,
  private, hidden and restricted settings.

### US-192 — Keep a run of joins in place while older history loads

As alice, I want the line that sums up a run of joins to grow where it stands
when older history arrives, so that scrolling back doesn't make it flicker.

Acceptance:

- A run of joins split across the first week's edge shows its newer half first,
  then counts the older joins into the same line without it ever leaving the
  page.

## Direct messages

### US-029 — Start a one-on-one chat

As alice, I want to start a private conversation by searching for someone, so
that I can message them directly.

Acceptance:

- "Start New Conversation" suggests bob as she types his name, and selecting
  him plus "Create Conversation" opens a conversation with a usable composer.
- The conversation appears at the top of her list, labeled with bob's name.
- Bob's profile page offers a "Message" button that opens the same conversation;
  her own profile offers none.
- A profile modal has no such button, so its "..." menu offers "Send Message"
  instead; the profile page's menu does not repeat it.

### US-030 — Start a group chat

As alice, I want to message several people at once, so that we can all talk in
one place.

Acceptance:

- Selecting both bob and carol in the start-a-chat dialog opens a single
  conversation containing both.
- The header shows a combined label rather than one name.
- Opening the conversation's member list shows both participants, and clicking
  one opens their profile.

### US-031 — Direct messaging has to be switched on

As alice, I want to be told when messaging isn't set up — mine or my recipient's
— so that I understand why a conversation looks stuck.

Acceptance:

- Entering chat before ever enabling DMs shows an "Enable direct messaging?"
  dialog instead of the chat UI; enabling proceeds to the flow she started and
  the prompt does not return.
- Opening a conversation with bob, who has never enabled DMs, shows a banner
  naming him and leaves the composer disabled.
- After bob enables DMs and alice reopens the conversation, the banner is gone
  and the composer works.

### US-032 — Exchange messages in a conversation

As alice, I want to send messages to bob and read the thread easily, so that we
can hold a conversation.

Acceptance:

- Sending adds the message to alice's thread immediately, attributed to her, and
  clears the composer.
- The message appears in bob's already-open conversation without a reload.
- Messages render chronologically with a date divider between days, and
  consecutive messages from the same sender show the name and avatar once rather
  than on each.

### US-033 — Browse and search your conversations

As alice, I want all my conversations in one list I can filter, so that I can
find the right one fast.

Acceptance:

- The chat list shows every conversation, most recently active first, each with
  participant names, a last-message preview, and a timestamp.
- Typing bob's name narrows the list to conversations involving him, and
  clearing it restores the full list.

### US-034 — Track and clear unread conversations

As alice, I want unread conversations to stand out and be clearable in bulk, so
that I always know what's new without opening everything.

Acceptance:

- A message bob sends while alice is elsewhere marks that conversation unread in
  her list.
- Visiting the conversation and navigating away clears its indicator.
- "Mark all read" from the chat menu clears every conversation's indicator at
  once, and they stay clear on return.

### US-035 — Reply to, edit, and react to a direct message

As alice, I want the same message-level actions in chat as in rooms, so that
conversations are as expressive as rooms are.

Acceptance:

- Choosing reply on bob's message shows a preview above the composer, and the
  sent reply visibly quotes his message; the preview's close button clears it
  without sending.
- "Edit Message" on alice's own recent message loads it into the composer with
  an editing indicator, and submitting replaces that message's content for both
  of them rather than adding a new one, still quoting what it replied to;
  pressing up in an empty composer starts editing her most recent message.
- Choosing an emoji from the reaction picker shows the reaction under the
  message for both, and clicking her own reaction again removes it.

### US-036 — Receive a new conversation live

As alice, I want a conversation someone starts with me to appear on its own, so
that I never miss a first message.

Acceptance:

- With alice's chat list open and bob starting a new chat from his own session,
  a conversation with bob appears in her list without a reload.
- Opening it shows his message.

### US-108 — Read messages from a relay you only use for messages

As alice, I want the conversations on my messaging relay to load even when that relay is not one
of my spaces, so that direct messages work wherever I have pointed them.

Acceptance:

- With alice's messaging relays naming a relay she has not joined and neither reads from nor
  publishes to, a conversation held there still appears in her chat list and opens with its
  history.
- That relay hands her messages to nobody but her, so her messaging relay list is the only thing
  that can vouch for her to it.
- A messaging relay list written by another client, naming the same relay without the trailing
  slash, is honoured the same way.

### US-109 — Keep a conversation or room I have already read

As alice, I want a conversation or room I have already read to stay readable, so that my history
does not shrink to whatever the relays it arrived from happen to still be holding.

Acceptance:

- With a conversation open and read, closing the app and opening it again shows the same messages,
  whether or not the relay they arrived from still serves them.
- A room I have already opened keeps its messages the same way, whether or not its space still
  serves them.
- A message deleted or edited out of that conversation stays gone across the same restart.
- A reaction I left on one of its messages is still there after the same restart.

### US-128 — Keep messages from strangers out of my conversations

As alice, I want messages from people I have no connection to held apart from the conversations I
care about, so that a stranger cannot bury them.

Acceptance:

- The chat list has a Conversations tab and a Requests tab, each with its own count.
- Someone I follow opens under Conversations and someone I share nothing with opens under Requests.
  A sender enough of my follows follow and a message carrying enough proof of work each count as a
  connection too, but sharing a space with someone doesn't.
- Choosing Requests shows the chat held there, and it reads and opens like any other.
- A chat I have written in appears under Conversations whatever I know about the other person,
  so answering a request moves it there.

### US-180 — Mute a conversation

As alice, I want to mute one conversation, so that a chatty contact stops interrupting me without leaving my list.

Acceptance:

- The conversation's header menu offers Mute conversation, which shows a spinner until the settings are saved and then draws a bell-off icon in the list where the unread dot would be.
- A new message in a muted conversation updates its row under Conversations and raises no dot, no notification and no count in the title, while a message in a conversation she hasn't muted raises all three.
- A muted conversation's messages leave Home's activity stream as well (decision D1).

### US-181 — Unmute a conversation from message settings

As alice, I want my mutes to reach my other devices and to undo them from one list, so that I don't have to find each conversation again.

Acceptance:

- Muting a conversation on one device takes its unread dot off the list and its count off the title on another the next time that one opens, although the message is still unread.
- Message settings lists every muted conversation with an Unmute button. Unmuting there and going back keeps the mute, and unmuting and saving lifts it, so an unread message shows its dot again.

### US-182 — Keep messages from someone I muted in Requests

As alice, I want messages from someone I muted held in Requests, so that muting a person also keeps them out of my conversations.

Acceptance:

- A conversation with a muted person stays under Requests even when alice follows them and has written to them.
- A group conversation with a muted person in it stays under Requests too, since every other member has to be let in.
- Unmuting the person from their profile moves both back to Conversations.

### US-183 — Choose which rules let a conversation out of Requests

As alice, I want to choose which connections count, so that I decide what reaches my conversations.

Acceptance:

- Message settings, in the chat menu, has a toggle each for people she has replied to, people she follows, the web of trust and proof of work, and a threshold slider for the last two whose value shows in the rule's description.
- With every rule on, a follow, someone three of her follows follow, a stranger who sent from the app (which adds 16 bits of proof of work), a stranger she answered and a stranger she wrote to first all land under Conversations.
- Raising the web-of-trust threshold above a sender's score, turning proof of work off and turning "People I've replied to" off each move the conversations that rule let in to Requests once the settings are saved, and leave a follow where it is.

### US-184 — Read a message out loud from the phone's message sheet

As alice on a phone, I want Read Out Loud in a message's sheet to work the first time, so that the speech service prompt doesn't vanish before I can answer it.

Acceptance:

- Read Out Loud in a message's long-press sheet, in a room or a conversation, closes the sheet and opens "Enable read out loud?", which stays open.
- Picking a service and saving its key reads the message.

### US-200 — Call someone from a conversation

As alice, I want to call bob from our conversation, so that we can talk when typing is too slow.

Acceptance:

- The call button in the conversation's header shows her "Ringing…" while bob's client rings: over the conversation when he has it open, and otherwise as a banner whose Open button takes him there, offering Accept and Decline.
- Accepting connects them, and both sides show a running timer.
- The microphone button mutes and unmutes her, and its label says which it will do.
- Minimizing the call leaves a banner carrying its timer, and opening the banner brings the call back.
- Hanging up shows "Call ended" on both sides, and both conversations keep a "Voice call" entry with how long it lasted, which is still there after a restart.

### US-201 — Only a conversation that fits in a call offers one

As alice, I want the call button only where a call can be placed, so that I'm not offered one that can't work.

Acceptance:

- A one-to-one conversation has a call button, and Note to self has none.
- A conversation with five others has one, and one with six has none.
- In a conversation with someone who has never enabled direct messages the button is disabled, and its tooltip says "Everyone here needs direct messages enabled to call".

### US-202 — Decline a call

As bob, I want to decline a call, so that alice knows I can't talk now.

Acceptance:

- Declining shows alice "Call declined".
- Her conversation records "Voice call declined" and his "Declined voice call".
- While bob's own call rings or runs, his client turns hers away for him: she sees "They're on another call" and her conversation records "Voice call, busy".

### US-203 — A call nobody answers stops ringing

As bob, I want a call I didn't pick up to stop ringing on its own, so that a call alice gave up on doesn't keep ringing.

Acceptance:

- Alice hanging up while it rings stops bob's ringing.
- A call nobody answers for 30 seconds shows her "No answer" and stops his ringing.
- Each of those calls reads "Voice call, no answer" for her and "Missed voice call" for him.

### US-204 — A muted conversation or person doesn't ring

As bob, I want calls from a conversation or person I muted not to ring, so that muting someone silences their calls too.

Acceptance:

- With his conversation with alice muted, her call never rings, and it reads "Missed voice call" there.
- With alice on his mute list, her call doesn't ring either.

### US-205 — A call from a stranger doesn't ring

As bob, I want calls from people whose messages wait in Requests not to ring, so that a stranger can't ring me.

Acceptance:

- A call from someone whose conversation is under Requests doesn't ring and reads "Missed voice call".
- No busy reply goes back, so the caller's call runs out with "No answer" as though he were away.

### US-206 — A call rings with message alerts off

As bob, I want to know whether calls ring after I turn message alerts off.

Acceptance:

- With alerts disabled from the chat menu, a call from someone he follows still rings. Decision D2 is open, so this records today's behavior.

### US-207 — Answer or decline on one of two devices

As bob signed in on a phone and a laptop, I want a call to ring on both and stop on both, so that I can pick it up on either.

Acceptance:

- Both devices ring.
- Accepting on one connects the call and shows "Answered on another device" on the other.
- Declining on one shows "Call declined" on the other and on alice's.

### US-208 — Answer a video call without a camera

As bob, I want to answer a video call when my camera can't be used, so that we can still talk.

Acceptance:

- Accepting a video call while the camera fails answers it with the camera off, and both sides show a running timer (finding DMC-1: today the call fails).

### US-209 — A call that can't connect says so on both sides

As alice, I want to be told when a call couldn't connect, so that I don't think bob hung up on me.

Acceptance:

- When a call is answered but no connection forms, both sides show "The call couldn't connect" after 30 seconds, rather than the side whose timer runs out second showing "Call ended" (finding DMC-5).

### US-210 — Read a message out loud during a call

As alice in a call, I want to choose between the call and a message read out loud, so that one doesn't talk over the other and I don't lose the call for nothing.

Acceptance:

- With no speech service set up, Read Out Loud asks for one first and doesn't mention the call, and going back leaves her in the call.
- Once a service is set up, "Leave the call?" asks before anything is sent, with a "Leave and read" button.
- Leaving ends the call on both sides and reads the message.

### US-211 — A call that rings while a message is read

As alice, I want a call that rings while I'm reading to stay ringing, and answering it to stop the reading, so that I can pick up without the two talking over each other.

Acceptance:

- A call still ringing for her isn't one she's in, so Read Out Loud doesn't ask to leave it, and it keeps ringing on both sides.
- Answering a call, or starting one or joining a voice room, stops a message being read out loud.

### US-212 — Replace a speech service key that was turned down

As alice, I want to be asked for a new key when the speech service turns mine down, so that a revoked key doesn't end in a generic error.

Acceptance:

- When the service answers Read Out Loud with a 401, "Enable read out loud?" opens again with the service's own reason, as in "OpenRouter turned down your key: Invalid API key".
- Any other refusal, such as a 403 for moderated input, shows "Failed to read the message out loud:" with the service's message.
- Saving another key reads the message she asked for, without a warning.

## Articles & threads

### US-037 — Write and publish an article

As alice, I want to publish a long-form article to a space, so that members can
read something longer than a chat message.

Acceptance:

- Submitting with no title, or with a title and no body, shows an error toast
  and publishes nothing.
- Publishing a complete article closes the modal and puts it at the top of the
  space's Articles list.
- Closing the composer without publishing preserves the entered title and body
  when it is reopened; after a successful publish the composer starts blank.

### US-038 — Browse, filter, and read articles

As bob, I want to narrow a space's articles and read one in full, so that I can
find and consume what interests me.

Acceptance:

- The Articles page lists each article with its author, published date, and a
  preview; clicking an author or a topic filters the list, and combining both
  narrows to articles matching both.
- An article with more topics than fit on one line wraps them inside its card
  rather than pushing its reactions and action menu off the edge.
- Opening an article shows its title, cover image, summary, published date, and
  full content, with the title matching its list card.
- Markdown in the body renders as real headings, bold text, and bullet lists,
  and a raw npub reference renders as an "@displayname" link.

### US-039 — Comment on an article

As bob and carol, we want to comment on an article and reply to each other, so
that we can discuss it under the piece itself.

Acceptance:

- Bob's comment on alice's article appears listed under it.
- Carol's reply to bob renders nested beneath his comment rather than as a
  top-level comment.
- Alice sees both and can add her own comment at the root, optionally attaching
  an image to it.
- Every comment on an article posted in a room is tagged into that room, so the
  relay handles it as part of the group.

### US-040 — React to a post with an emoji

As bob, I want to react to articles, comments, thread posts, and notes, so that
I can respond without writing.

Acceptance:

- Choosing an emoji on an article records bob's reaction as a count of 1 on the
  react button itself, highlighted as his own, rather than as a pill carrying the
  emoji. Choosing the same emoji again removes it and the count goes with it.
- A thread post reacts the same way.
- A comment and a note take a plain like instead of opening the emoji menu, so
  the react button counts bob's like on the first click and drops it on the
  second.

### US-041 — Publish an article from a room

As alice, I want an article I write inside a room to be announced there, so that
the room sees it without me posting a second time.

Acceptance:

- Publishing from a room's compose menu posts a quote of the new article into
  that room's chat.
- The article's detail page and list card show a "Posted in #room" badge.
- Clicking that badge navigates to the room it names.

### US-153 — Read an article linked from a note

As alice, I want an article a note links to to open as a page I can read, so
that following a link does not drop me into a space I have never heard of.

Acceptance:

- Clicking a quoted article whose relay is not one of alice's spaces opens
  `/articles/<naddr>` rather than that relay's space.
- The page carries the article's title, body and comments, and no prompt to
  join a space.
- An article on a space alice has joined still opens inside that space.

### US-160 — Edit an article you wrote

As alice, I want to change an article after publishing it, so that I can fix it
without losing where and when it went out.

Acceptance:

- "Edit Article" in the menu beside the title opens the form filled with the
  article's title, teaser and body.
- Publishing an edit keeps the article's identifier, room, publication date,
  title, teaser, cover and topics, and reads a hashtag in the new text into its
  topics.
- Clearing the teaser and removing the cover takes both off the article.

### US-161 — Edit an article another client wrote

As alice, I want an edit to leave alone what my other client put on an article,
so that a sensitive article keeps its warning.

Acceptance:

- Publishing an edit, even with no change, keeps the article's content warning,
  zap splits, alt text, client, labels and event references.

### US-162 — Keep a room's article in its room

As alice, I want the network's article page to open only articles outside a
room, so that a room's article is never read or edited away from its members.

Acceptance:

- An article outside any room opens on its network page, and its "Edit Article"
  opens the network edit form filled with its title.
- A room's article opened by its network address, or at that address's edit
  page, shows "Failed to load article." even though the relay sent it.

### US-163 — Italicize a mention in an article

As alice, I want to put a mention in italics, so that readers see it emphasized
rather than wrapped in underscores.

Acceptance:

- Selecting a mention and pressing Italic publishes it wrapped in underscores
  with nothing between them and the mention, and readers see it in italics.

### US-164 — Add several images to an article at once

As alice, I want to pick several images in one go, so that a photo set doesn't
take one trip to the file picker each.

Acceptance:

- Two images picked together from "Add an image" are published with an imeta
  tag each and shown in the article.
- Editing the article shows both as image cards, and publishing the edit keeps
  both imeta tags.

### US-168 — Go back from an article on a phone

As alice, I want a back arrow on an article on my phone, so that I can leave it
without a hardware back button.

Acceptance:

- The back arrow above an article opened from the articles list returns to the
  list.
- Opened from a link with no history behind it, the back arrow still leaves the
  article for a page of the app.

### US-154 — Review the spaces and rooms that differ from your defaults

As alice, I want to see every space and room I've set apart from my defaults,
so that I can find and undo one without remembering where it was.

Acceptance:

- Settings › Alerts lists each space with settings of its own or rooms that
  have some, with those rooms indented beneath it. Each row has a phrase for
  what applies and a Change button that opens its dialog.
- Changing a default removes the overrides that now match it, and their rows
  go with them.

### US-042 — Start a thread and see it filed under its room

As alice, I want threads grouped by the room they belong to, so that the Threads
page stays organized.

Acceptance:

- Creating a thread from a room's compose menu files it under that room's board
  and posts a quote of it into the room's chat.
- Each board on the Threads page has its own create button, and a thread started
  from it is filed under that board.
- The "General" board is always present, so a thread belonging to no room can be
  started from the Threads page.
- Each board row shows the topic title, author, reply count, and last-post time.

### US-043 — Reply to a thread and to a specific post

As bob and carol, we want to answer a thread as a whole or one post inside it,
so that responses connect to the right thing.

Acceptance:

- "Reply to thread" opens a composer with no quoted parent, and submitting
  appends a post and increments the reply count on the opening post.
- "Reply" on a single post shows "Replying to" that post, which can be cleared
  before submitting.
- A reply to a thread in a room is tagged into that room, so the relay handles
  it as part of the group.
- The opening post stays above the replies, and the thread's author carries an
  "OP" badge wherever their posts turn up.

### US-044 — Navigate a long thread

As bob, I want a long thread to open on its newest replies with the earlier ones
within reach, and its posts individually linkable, so that I can catch up on it
and point people at one message.

Acceptance:

- A thread with more than 20 replies opens on its newest 20, under the opening
  post, with a "Show earlier replies" control naming how many are still hidden.
- That control reveals the next 20 without leaving the page, and its count drops
  to match.
- "Permalink" on a post copies a link to that post.
- Opening that link as carol loads the thread, reveals the post it names however
  far back it is, and scrolls it into view.

### US-045 — Turn a chat message into a thread

As bob, I want to promote an interesting message to a thread, so that the
discussion can continue somewhere more structured.

Acceptance:

- "Create a Thread" from a room message's menu opens the thread composer
  pre-filled with a quote of that message.
- Publishing files the thread under that room's board.
- The message it was created from carries a link to the thread, which opens it.
- Opening the thread shows the quoted original message as part of the opening
  post.

## Community features

### US-046 — Create and browse a calendar event

As alice, I want to put an event on the space's calendar, so that members can
see when it is happening.

Acceptance:

- The create form requires a title and a start/end time.
- Submitting closes the modal and lists the event under its date on the Calendar
  page.
- Switching to the Agenda view scrolls to today or the next upcoming event.

### US-047 — Manage your own calendar event

As alice, I want to correct or cancel an event I created, so that the calendar
stays accurate.

Acceptance:

- Clicking an event opens a detail page showing title, date, location, and host.
- As the author, alice sees Edit, which pre-fills the form; saving updates the
  detail page.
- Deleting the event after confirming removes it from the calendar list.

### US-048 — Create a poll and vote on it

As alice, I want to run a poll, so that the room can decide something together.

Acceptance:

- Creating a poll requires a question and at least two options, which can be
  reordered by dragging.
- Selecting an option casts alice's vote and updates that option's count and
  progress bar.
- bob, in a separate session, sees alice's vote reflected and his own vote
  appears in her view without a reload.
- On a multiple-choice poll, two options can be selected together and both
  publish once the delay elapses; unchecking one before then keeps it out of the
  vote.

### US-049 — A closed poll shows final results only

As alice, I want a poll past its end time to stop taking votes, so that the
outcome is unambiguous.

Acceptance:

- A poll whose end date has passed shows "Ended" with the time, in place of
  voting controls.
- Counts and progress bars still render from the votes already cast.
- No radio or checkbox inputs appear on its options.

### US-173 — Vote on a poll where it is listed

As alice, I want to vote on a poll wherever I come across it, so that voting
never takes me away from the list or feed I am reading.

Acceptance:

- In a space's Polls list, tapping an option's radio or its label casts the
  vote, and tapping its vote count or progress bar neither reloads the page nor
  leaves the list.
- In the Network tab, voting on a follow's poll casts the vote without opening
  the poll, and two boxes ticked together on a multiple-choice poll go out as one
  response.
- With the poll opened over the Network tab, the option voted for in it stays
  checked there and on the card underneath.

### US-050 — Create a funding goal and track its progress

As alice, I want to raise money for a purpose and show how it's going, so that
members can see the momentum.

Acceptance:

- Creating a goal requires a title and details; the sats target defaults to 1000
  and can be set by field or slider, and a deadline and cover image are optional.
- The goals page is a board: space-wide totals, live/funded/ended filters, and a
  sort by recent activity, age, progress or deadline.
- The goal's detail page shows the amount funded against its target on a
  progress meter, with what is left to raise and how long it has left or has
  been running.
- A goal with contributions names its backers, ranked by what each gave, with
  the comment that came with the zap.

### US-051 — Post, edit, and close out a classified listing

As alice, I want to list something for sale and mark it sold when it's gone, so
that nobody chases a listing that's finished.

Acceptance:

- Creating a listing requires a title and description; price defaults to 0 with
  a selectable currency, images attach, and topics come from a multi-select.
- The listing appears in the Classifieds list with its title and price.
- Editing pre-fills the form with current values, and saving with status "Sold"
  shows a Sold badge on both the listing's detail page and its list item.

### US-052 — Comment on and react to community posts

As bob, I want to react and comment on events, polls, and goals, so that I can
register interest and ask questions.

Acceptance:

- Adding an emoji reaction to alice's calendar event records it under his name.
- His comment appears in the replies thread on the event, and alice sees it.
- With more than four replies, a "show all" control expands the rest.

### US-053 — Browse and search the library

As alice, I want to search curated links and open a shelf, so that I can find
resources members have collected.

Acceptance:

- A shelf card carries its title, its description, how many links are on it and
  who has contributed.
- Typing a term filters the shelves to those whose title, description or topics
  match, and lists the links that match from any shelf.
- Opening a shelf shows its links; one that already holds a link still offers
  "Add a link".
- Alice is offered "Create Shelf" and "Add a link" on someone else's shelf, and
  not its "Edit shelf". Its "Delete shelf" opens a dialog saying only the author
  or an admin can delete a shelf.

### US-054 — Curate the library

As bob, I want to organize shelves and the links on them, so that members find
good material first.

Acceptance:

- Creating a shelf with a title, description and topics opens it; editing it
  from its menu updates its page, and deleting it returns to the library.
- Several links pasted at once each become a link of its own and are offered no
  title or description between them: an external url renders as the link, a
  nostr note link as the note it points at.
- "Add to Library" on a post (for example a poll) with a shelf selected adds it
  as a link on that shelf; with no shelves yet, the dialog prompts to create
  one.
- Renaming a link from its menu republishes it under the new title.
- bob signs through a browser extension, so everything he publishes here is
  signed by something outside the page.

### US-137 — Discuss a shelf and a link on it

As alice, I want to comment on a shelf and on one link on it, so that a question
about what was collected sits with what it is about.

Acceptance:

- Opening a link raises its own discussion, and a comment posted there appears
  under it.
- A link's card counts the comments on it.
- The shelf has a discussion of its own, for anything about the collection
  rather than about one link.

### US-138 — Manage a shelf as a list

As bob, I want to work through a shelf as a list, so that tidying up many links
costs one action rather than one each.

Acceptance:

- A shelf renders as cards or as a list, and the list gives every link a
  checkbox with a select-all above them.
- Moving the selected links to another shelf files them there and takes them off
  this one.
- Deleting the selected links for everyone asks for confirmation first.

### US-139 — See who built a shelf and where its links point

As alice, I want to see who contributed to a shelf and what each link points at,
so that a collection reads as somebody's work rather than a list of identifiers.

Acceptance:

- A shelf header counts its contributors, opens the roster of them, and each name
  in it opens that person's profile.
- A link to a post reads as a short entity label in the list view, the same way
  rendered content names one.
- Following that label lands on the post.

### US-055 — Create community content from a room

As alice, I want to start a poll, event, goal, or listing straight from the room
composer, so that the room sees it immediately.

Acceptance:

- The composer's "Attach or create" menu lists the content types that can be
  created and shared into the room.
- Choosing one opens its creation form, and submitting posts a quoted link to
  the new item into the room.
- Clicking that quote navigates to the item's detail page.

## Composer & media

### US-056 — Autocomplete a mention or a room reference

As alice, I want to pull people and rooms into a message as I type, so that
readers can follow them.

Acceptance:

- Typing "@" plus a few letters opens a dropdown of matching profiles, ranking
  room and space members first, and narrowing as she types.
- Selecting bob inserts a mention that renders his name in the composer and in
  the sent message.
- Typing "~" opens a list of rooms; selecting one inserts a reference that
  renders as a clickable link once sent.

### US-057 — Attach and send an image

As alice, I want to put a picture in a message, so that I can share something
visual.

Acceptance:

- Choosing an image from the composer's add menu shows a spinner and disables
  sending until the upload finishes.
- Deleting an attachment whose upload has not finished re-enables the composer.
- After sending, the image renders inline in the timeline for bob as well; a DM
  behaves the same for its recipient.
- Dropping an image onto the composer, or pasting one from the clipboard,
  attaches it the same way.
- A photo in a format the browser cannot decode is uploaded as it is, rather
  than stranding the composer on a compression that cannot run.
- Leaving the room while an upload is in flight keeps the attachment, and the
  composer it comes back to finishes the upload rather than waiting for good.
- A file the editor has no node for attaches as a link instead. What the server
  refuses stays in the composer with its reason on its card, and holds back
  sending until it is removed.

### US-219 — Upload where a space keeps its media server for members

As alice, I want an image to upload even when a space's own media server only
takes uploads from its members, so that posting in a space anyone can post in
doesn't fail on the picture.

Acceptance:

- In a space whose relay runs a media server, an image is uploaded there.
- When that server refuses the upload as unauthorized (401 or 403), the image
  goes to alice's own media server, or the default one, and the message sends.

### US-142 — An upload that never answers gives up

As alice, I want a stalled upload to fail on its own, so that a server that stops
answering doesn't leave the composer unusable.

Acceptance:

- A file the editor has no node for holds the composer open while it uploads, and
  nothing is there to delete.
- A blossom server that never answers the upload gives the composer back when the
  deadline passes, with the error on the file's card.

### US-058 — Drafts survive navigating away

As alice, I want an unsent message to still be there when I come back, so that I
don't lose what I was writing.

Acceptance:

- Typing partial text in a room, navigating to another room, and returning shows
  the text still in the composer.
- The same holds for a conversation in chat.
- Sending the message clears its draft, so the composer is empty on the next
  visit.

### US-059 — Cancel a reply or edit in progress

As alice, I want to back out of a reply or an edit cleanly, so that a false
start doesn't get published.

Acceptance:

- The reply banner and the "Editing message" banner each close via their X or
  Escape.
- Dismissing leaves the original message unchanged and sends nothing.
- The composer returns to composing a new message with its previous draft
  intact.

### US-125 — Dictate a message

As alice, I want to speak a message instead of typing it, so that I can write
one without my hands.

Acceptance:

- The dictation button opens a recording dialog, which records from the moment
  it opens and shows the microphone level while it runs.
- Asking for a transcript with no provider set up offers to download the dictation model, and "Use an online service instead" opens the speech service prompt that reading a message out loud uses. Recording and sending a voice note asks for nothing.
- Both prompts sit over the dialog, and choosing an online service swaps the offer for its prompt. The recording pauses while they are open. Leaving them, or finishing the setup, returns to the dialog still recording, so the user records what they meant to say and asks for the transcript again.
- The speech service prompt says that recordings go to the service, and saving it counts as agreeing to that, so the transcript follows without another warning.
- While a transcription is out the dialog keeps showing the recorder, and it closes once the transcript is in the composer. Only a failed transcription shows a player.
- The dialog stays open while a transcription is out, with the button that asked
  for it busy, rather than handing the wait to the composer.
- A transcription that fails or comes back empty says so in that dialog, which
  keeps the recording so it can be played, tried again, sent or discarded.
- A key the speech service turns down says so in the dialog with the service's reason, "Update key" opens its prompt over the dialog, and the recording is transcribed once a new key is saved.
- Choosing to transcribe puts the transcript in the composer, ready to send.
- Dismissing the dialog while a transcription is out keeps the transcription,
  and the composer's own button shows the wait instead. A dismissed dialog never reopens by itself: a transcript goes into the composer, and a failure turns the button into "Open recording".
- Leaving the room while a transcription is still out does not lose it: the
  transcript goes into the room's composer once it is there.

### US-218 — Transcribe a recording on this device

As alice, I want my recordings transcribed on my own device, so that dictation costs nothing and the recordings it's confident in stay on my device.

Acceptance:

- Content Settings offers a dictation model to download, and shows how far the
  download has got.
- With the model downloaded, dictation transcribes on the device and asks for no
  speech service.
- A recording the model cannot read goes to the speech service rather than being
  transcribed as something else. So does one over five minutes long, and one the model fails on.
- With no speech service set up, a recording the model cannot read or one over five minutes long says why in the dialog, and "Use a speech service" opens the speech service prompt over it. The service transcribes the recording once it's saved, without the model reading it again.
- With the model downloaded and no speech service set up, dictation shows no privacy warning.
- Removing the model hands dictation back to the speech service, and the next transcript warns again before a recording goes to it.

### US-126 — Send a voice note

As alice, I want to send a recording as it is, so that the message carries my
voice rather than a transcript of it.

Acceptance:

- Sending it as a voice note uploads the recording and attaches it to the
  composer, and the dialog stays open with its button busy until it does.
- Sending the message publishes it with the audio, which renders as a player in
  the timeline.
- Discarding the recording instead leaves the composer empty and uploads
  nothing.

## Rich content & media rendering

### US-060 — Reveal a flagged sensitive message

As alice, I want a warning before flagged content is shown, so that I can choose
whether to look.

Acceptance:

- A message bob tags with a content warning renders as a card naming the reason,
  with a "Show anyway" button, in place of his text.
- Clicking "Show anyway" reveals his message content in the same spot.

### US-061 — Expand a long post

As carol, I want long posts truncated with a way to read the rest, so that one
post doesn't take the whole screen.

Acceptance:

- A post past the truncation threshold renders cut short with a "Read more"
  control instead of the full text.
- Clicking it reveals the full text in place, without navigating anywhere.

### US-062 — See images and video inline

As alice, I want shared media to play and display where it was posted, so that I
don't have to open links.

Acceptance:

- A message that is only an image url renders the image inline rather than as a
  link.
- Tapping the image opens a fullscreen lightbox, and tapping it again (or going
  back) returns to the room.
- A message that is only a video url renders an embedded player with visible
  controls.
- The expand button on a video opens the same fullscreen lightbox, which plays
  it with controls, and tapping its player does not open the file.
- Tapping the dark background around an image or a video closes the lightbox,
  while a tap on the video itself plays it.
- A video url mid-sentence opens that lightbox rather than downloading the file.
- A video that can't play shows a download card in place of the player, without the expand button.
- Playing audio keeps going when the screen sleeps or the app goes to the background, on the phone apps.

### US-063 — Preview a shared link

As alice, I want a link shared on its own to expand into a preview while a link
mid-sentence stays small, so that the timeline reads well either way.

Acceptance:

- A standalone url whose preview resolves shows a card with title, description,
  and image after a brief loading state.
- A standalone url with nothing usable falls back to the compact inline link.
- The same url embedded in a sentence renders as a compact inline link with no
  card.

### US-064 — Follow a link to another space

As alice, I want a link to one of this app's own spaces to be recognized, so
that it takes me there instead of out of the app.

Acceptance:

- A message containing the relay url of a second space renders as a named
  reference to that space rather than a raw url.
- Clicking it navigates into that space in the app, with no new tab opened.

### US-065 — See quoted and embedded content

As alice, I want quoted messages and posts rendered in place, so that I can
follow context and jump to the original.

Acceptance:

- Bob's reply to alice shows her original message embedded as a compact bordered
  quote strip.
- Clicking that strip takes alice to (or scrolls her to) her original message.
- A room message quoting a thread post renders as a bordered card naming the
  author and content.
- Clicking that card opens the quoted post.
- A quote whose event has not arrived shows a loading placeholder in its place.

### US-140 — Open a quote before it has loaded

As alice, I want a quote to open in the app whether or not its event has
arrived, so that tapping one never hands me to another client.

Acceptance:

- A quote surrounded by prose renders as a truncated label, and clicking one
  whose event has not arrived opens a modal saying it is loading, with no new
  tab opened.
- A quote whose event has to be fetched opens that event once it arrives.
- Clicking the label of a quoted thread opens that thread's page.

### US-174 — Go back from a quote to the note that quoted it

As alice, I want Back to return to the note I opened a quote from, so that
following a quote never loses my place.

Acceptance:

- Tapping a quote inside an open note opens the quoted note, and Back returns
  to the note that quoted it.
- The same holds for a quote that had not loaded when it was tapped and opens
  once it arrives.

### US-066 — See distinctive inline tokens

As alice, I want hashtags, mentions, emoji, code, and addresses to look
different from prose, so that a message's structure is readable at a glance.

Acceptance:

- A "#hashtag" renders with distinct highlighting, and a registered custom emoji
  shortcode renders as a small inline image instead of the raw text.
- Single-backtick text renders as an inline monospace snippet and a fenced block
  renders as a full-width code block.
- An inline snippet too long for the line wraps onto the next line, so the whole
  command stays readable rather than ending in an ellipsis.
- A mention renders as a clickable "@displayname" that opens that person's
  profile, and a plain email address renders as a mailto link.

### US-067 — Copy a shared invoice or token

As alice, I want a Lightning invoice or Cashu token in chat to be copyable
rather than a wall of text, so that I can use it elsewhere.

Acceptance:

- A message containing a bolt11 invoice renders as a compact chip with an icon
  and truncated value.
- Tapping the chip copies the full string and shows a "Copied to clipboard!"
  toast.
- A cashu token renders and copies the same way.

### US-165 — Read an article whose links try to run script

As alice, I want an article's links and images to be safe to click and load, so
that reading one can't run its author's code.

Acceptance:

- Links and images whose url is `javascript:`, `data:text/html`, an svg `data:`
  url, or a scheme split by an encoded tab render without an href or src.
- `<script>` and `<img onerror>` in the text never become elements, and no
  alert fires.
- An https link, an https image and a `nostr:` link beside them keep working,
  the `nostr:` one as a link inside the app.

### US-166 — Read an article crossposted with raw HTML

As alice, I want an article written as HTML on a blog to read as prose, so that
markup meant for another site doesn't show.

Acceptance:

- HTML comments, block tags such as `<div align="center">`, and inline
  `<a href>` and `<img src>` don't show as literal markup, and the text inside
  them reads as prose.

### US-167 — Read an article that fails to render

As alice, I want an article that can't be drawn to still show its text, so that
one bad reference doesn't blank the page.

Acceptance:

- An article whose content throws while it is drawn, such as an image link
  whose file name has a broken percent escape, shows its raw text in place of
  the markdown.

## Message delivery & reliability

### US-068 — Watch a delayed send, and cancel it

As alice, I want a window to take a message back before it leaves, so that I can
catch a mistake.

Acceptance:

- With a send delay configured in settings, sending a room message shows the
  bubble immediately with a "Sending..." label; once the relay confirms, the
  label clears and a "Message sent!" toast appears and dismisses itself.
- With the delay at 0, the message publishes immediately with no confirmation
  toast.
- Clicking Cancel during the delay removes the message from alice's own view,
  and bob never sees it even after the delay window passes.
- The same cancel works on a direct message, which never reaches bob's thread.

### US-069 — See why a message failed to deliver

As alice, I want a failed send flagged with the relay and the reason, so that I
understand what went wrong.

Acceptance:

- A message the relay rejects shows "Failed to send!" beneath its bubble once
  publishing completes, with the text still visible to alice and never visible
  to bob.
- Tapping the indicator opens a popover listing each target relay with a success
  or failure icon and a rejection reason, falling back to "request timed out" or
  "no details received".
- A DM that reaches one of bob's messaging relays but not the other shows
  "Partial delivery 1/2 relays" with one green check and one failure and reason.

### US-070 — Retry a failed relay

As alice, I want to retry only the relay that failed, so that I don't resend the
whole message.

Acceptance:

- Retry beside a failed relay re-publishes to that relay alone.
- For a chat message, a "Sending..." toast appears and becomes "Message sent!"
  once the relay confirms; a failed retry leaves no success message and can be
  retried again.
- A successful retry clears the "Failed to send!" indicator on the message
  itself, in a room and in a conversation.
- For an article or comment, a successful retry clears the "Failed to send!"
  indicator and restores the normal reaction and menu actions, with no toast.

### US-071 — Content posts show delivery status in place

As alice, I want articles and comments to report their status where they sit, so
that publishing feels the same as chatting without a popup.

Acceptance:

- A newly submitted article, thread, comment, poll, goal, event, or listing
  shows "Sending..." with a Cancel link in its actions row until the relay
  confirms.
- On confirmation the status disappears silently and the normal reaction and
  menu actions take its place.
- Cancelling during the send delay removes the post entirely from the list or
  thread it was posted into.
- A failed post shows "Failed to send!" in the same row, opening the same
  per-relay detail popover.
- The comment composer closes as soon as the comment appears, rather than
  waiting for the relay to confirm it.

### US-072 — A deleted post is marked deleted

As alice, I want a post I deleted to read as deleted, so that it isn't confused
with one still sending.

Acceptance:

- After alice deletes her own comment, article, thread, poll, goal, event, or
  listing, its row shows a "Deleted" pill.
- The pill replaces the reaction summary and menu actions.
- It takes priority over any pending or failed send status that would otherwise
  show.

### US-073 — A multi-part message reports one status

As alice, I want a message with text and an image to show a single status, so
that one send doesn't look like two.

Acceptance:

- Sending a DM with both a text portion and an image shows one "Sending..."
  toast, not two.
- It becomes "Message sent!" only once both parts have reached every relay.
- Each resulting bubble still carries its own failure indicator if that part
  fails.

## People & social

### US-074 — Find a person

As alice, I want to search for people by name, so that I can get to someone's
profile.

Acceptance:

- Typing a name in the search dialog filters results as she types, each showing
  avatar, display name, and about text.
- Only the ten best matches are listed.
- Clicking a result opens that person's profile.

### US-075 — View someone's profile

As alice, I want to see bob's public identity in one place, so that I know who
I'm dealing with.

Acceptance:

- His profile shows display name, avatar, banner, about text, and a shortened
  npub whose copy button confirms the copy.
- A status he has published shows what he is up to, and links to the url it
  names; an expired one shows nothing.
- A website he has set renders as a link.
- A Spaces panel lists the spaces he belongs to with a count, marks any alice
  also belongs to as "Member", and navigates to a space when clicked; with none,
  it shows an empty state.

### US-076 — Follow and unfollow

As alice, I want to follow and unfollow bob wherever I meet him, so that I
control who I keep up with.

Acceptance:

- His profile shows "Follow" while she doesn't follow him.
- Clicking it switches to "Unfollow" without a reload.
- Clicking "Unfollow" switches it back.
- His profile dialog carries the same control, and following from there sticks.

### US-077 — See web-of-trust standing build up

As alice, I want to see how known someone is in my network, so that I can judge
whether to engage.

Acceptance:

- Before anyone she follows follows bob, his reputation panel shows a low score
  and "not well known in your network".
- After alice follows carol and carol follows bob, his profile reads "Followed
  by 1+ people in your network" and lists carol.
- The trust ring shown beside his name elsewhere in the app fills in further
  than before.

### US-078 — Edit your own profile

As alice, I want to update my name, bio, and pictures, so that people see my
current identity.

Acceptance:

- Her own profile shows "Edit profile" instead of Follow and Message, and the
  form is pre-filled with her current name, about text, avatar, and nostr
  address.
- Changing the name and about text and saving shows a success toast and updates
  the profile immediately.
- Uploading a new avatar updates the avatar shown, and changing the banner
  updates the banner at the top of her profile.

### US-079 — Read a person's notes

As bob, I want to browse alice's notes on her profile, so that I can catch up on
what she has posted.

Acceptance:

- Her profile lists her notes below her header, newest first, each showing her
  name, avatar, content, and a relative timestamp.
- A reply of hers is drawn underneath the note it answers rather than as a card
  of its own.
- A note she has pinned appears above newer unpinned notes.
- Scrolling to the bottom loads older notes automatically; a profile with no
  notes shows a loading indicator that resolves to "No notes found for this
  profile."
- A note alice publishes from her own session appears at the top of bob's open
  view without a reload.

### US-134 — Write a public post

As alice, I want to write a post from my own profile or from my network feed, so
that the people who follow me see it.

Acceptance:

- "Create post" on her profile and at the top of home's Network section both
  open the same composer.
- Submitting it publishes the post to her own relays.
- A toast says the post went out, and offers to open it.

### US-150 — Post an article or a poll

As alice, I want to pick what kind of post I am writing, so that a long-form
article or a poll reaches my followers the same way a note does.

Acceptance:

- "Create post" opens the note composer, and the arrow beside it offers Poll and
  Article.
- An article opens the full page composer, goes out as a kind 30023 carrying its
  title, and her profile draws it with the article renderer rather than as a wall
  of text.
- A poll goes out carrying the relays its votes live on, so her profile draws its
  options and she can vote on it there.

### US-149 — Quote a note in a post of your own

As alice, I want to quote someone else's note in a post of my own, so that my
followers see what I am answering.

Acceptance:

- "Quote Note" on a note opens the public post composer with the note already in
  it.
- The post goes out with a q tag naming the quoted note, and its content opens
  with the entity that draws the embed.

### US-080 — Preview a profile from anywhere

As alice, I want to click a name or avatar wherever it appears, so that I can
check who someone is without losing my place.

Acceptance:

- Clicking bob's avatar or mention in a member list or message opens a popover
  with his avatar, name, about text, status, and badges.
- The popover offers "View Full Profile", which navigates to his profile page.
- Closing the popover leaves alice where she was.

### US-081 — Inspect and share a profile

As alice, I want a profile's raw details and a shareable code, so that I can
verify an identity or pass it on.

Acceptance:

- "Profile Info" shows account creation date, a copyable nprofile link, the
  npub, and the raw profile event, with copy buttons that confirm.
- "Share" shows a scannable QR code and a copyable profile link.

### US-082 — Mute an account

As alice, I want a muted person's content hidden until I ask for it, so that
muting actually declutters my feeds.

Acceptance:

- Searching for bob in Muted Accounts under Settings › Content adds a removable
  badge with his name, and saving persists it across a reload.
- His profile then says "You have muted this person." where his notes were.
- Removing his badge and saving makes his notes display normally again.

### US-220 — Mute on one device, muted on all

As alice, I want a mute I make on one device to apply on my others while they're open, so that I don't see the person again before I restart the app.

Acceptance:

- With bob's profile open on two devices, muting him on one says he is muted on the other without a reload.

### US-170 — Mute words in what the network shows

As alice, I want to mute words, so that public posts about things I don't want
to read stay out of my network feed.

Acceptance:

- Under Settings › Content, a word entered into Muted Words becomes a removable
  badge, and Save Changes keeps it across a reload, including a word still being
  typed when Save is pressed.
- A follow's note holding a muted word as a whole word, in any case or
  alphabet, is left out of the Network tab: muting "ass" leaves out "you ASS!"
  and keeps "first class all the way", and muting "кот" leaves out "мой кот
  спит" and keeps "смотри, котик".
- A room message holding a muted word shows as usual.

### US-171 — Mute people by a word in their name

As alice, I want a muted word to catch the names people go by, so that an
account calling itself a giveaway is muted whatever it posts.

Acceptance:

- A follow whose display name holds a muted word has his notes left out of the
  Network tab when his profile is already loaded.
- When his name only arrives after his note is drawn, the card turns into "This
  person's name contains a word you muted." in place.
- The domain of a NIP-05 address is not part of the name, so muting "primal"
  leaves a follow named "Dave Diver" at `dave@primal.net` in the feed.

## Settings & preferences

### US-084 — Block a relay you never want used

As bob, I want to block a relay, so that nothing I do reaches out to it.

Acceptance:

- Settings › Privacy shows how many relays are blocked, and opening that list
  from there offers a picker of the relays the client knows about.
- A relay added there appears in the blocked list and the count goes up.
- The picker stops offering a relay once it is blocked, while still offering the
  others.

### US-086 — Configure alerts

As alice, I want to choose what notifies me and how, so that alerts match how I
want to be interrupted.

Acceptance:

- Settings › Alerts opens with toggles reflecting the stored preferences; saving
  shows a confirmation toast and the values survive a reload.
- With every channel off, the defaults section (messages in spaces, reminders,
  direct messages) appears disabled.
- The defaults sync with alice's other devices; push, sound, badge and reminder
  times stay on each device.
- Turning on push notifications triggers a browser permission request; if
  permission is refused, an error toast reports it and the push toggle settles
  off, leaving badge and sound settings untouched.
- "Discard Changes" reverts unsaved edits to the last saved values.
- Events alice is going to are set to remind her once, five minutes ahead. Lead
  times are measured in minutes, and she can add and remove them.
- Saving a reminder less than a minute before the event shows an error and does
  not save.

### US-087 — Configure content display

As alice, I want to control whether sensitive content and media are shown, so
that my feeds match my comfort level.

Acceptance:

- Turning off "Hide sensitive content" and saving persists across a reload.
- With "Show media" off, a message that is only an image url renders as a plain
  compact link instead of an inline image.
- With "Show media" off, a standalone external link renders as a plain compact
  link with no preview card or spinner.

### US-088 — Adjust send delay and media servers

As alice, I want to set how long sends are held and where uploads go, so that
the editor behaves the way I want.

Acceptance:

- Moving the send-delay slider updates the displayed seconds live, and the value
  persists after a reload.
- "Add Server" appends an editable media server entry, and removing one drops it
  from the list.
- Saving shows a success toast.

### US-089 — Configure privacy preferences

As alice, I want control over relay authentication and usage reporting, so that
I can manage the tradeoffs myself.

Acceptance:

- Turning on "Authenticate with unknown relays" and saving persists across a
  reload.
- Turning off "Report usage" and saving persists across a reload.
- Saving another Dufflepud server moves the app to it, and the default server isn't contacted
  again, including after a reload.
- "Discard Changes" reverts unsaved toggles.
- On a phone, "Save Changes" can be tapped rather than sitting under the mobile
  nav.

### US-129 — Raise the thresholds a stranger has to meet

As alice, I want to set how much proof of work and how many vouches a stranger
needs, so that I decide what reaches my conversations.

Acceptance:

- The proof-of-work and web-of-trust sliders start at 16 bits and 3 people, and
  moving either updates the value beside its label live.
- Saving persists both across a reload.

### US-090 — Change the app's appearance

As alice, I want to set color scheme, visual theme, and font size, so that the
app looks and reads the way I want.

Acceptance:

- Selecting "Dark" applies the dark theme to the document immediately, and
  "System" follows the OS color-scheme preference.
- Choosing a different app theme applies it and persists after a reload.
- Dragging the font-size slider updates the displayed percentage, and the
  size applies and persists across a reload as soon as the slider is released.

### US-091 — Set up how people zap you

As alice, I want a lightning address on my profile and sensible preset amounts,
so that zapping works without a connected wallet.

Acceptance:

- The wallet page shows "Not set" with no lightning address; entering one and
  saving updates the profile and the page, and clearing it returns to "Not set".
- "Add amount" appends an editable preset, and saving a zero or negative amount
  shows an error and does not save.
- The last remaining preset cannot be removed, and saved amounts persist across
  a reload.

### US-188 — Set my defaults with every alert channel off

As alice, I want to set my default levels with push, sound and badge all off, so that I still choose which rooms show unread dots.

Acceptance:

- With every alert channel off, the defaults card on Settings › Alerts can still be changed, since its levels also decide the unread dots. This replaces US-086's greyed-out card if finding NTF-8 is accepted.

### US-189 — Leave a space and join it again at my default level

As alice, I want leaving a space to forget how I had it set, so that joining it again starts from my defaults.

Acceptance:

- Leaving a space removes its own setting and its rooms' settings from the overrides on Settings › Alerts.
- Joining it again offers the default level in the join dialog, and joining at the default brings none of the old settings back.

### US-215 — Choose a speech service, or none

As alice, I want to pick the online service that reads messages out loud and transcribes my recordings, so that my words go only where I choose.

Acceptance:

- Content Settings offers OpenRouter, PPQ, Together AI, Venice and a custom server, or None.
- A named service needs an API key, so saving one without a key shows an error and saves nothing.
- A saved service and its key survive a reload. Choosing None and saving removes the service.

### US-216 — Use a speech server of my own

As alice, I want to point read out loud and dictation at a server I run, so that my words go to no one else.

Acceptance:

- A custom server asks for its URL, a key it can do without, and a transcription model, a speech model or both.
- Saving refuses a URL that isn't http or https, one with a login, a query or a fragment, and a server with neither model, saying which.
- The URL is saved without a trailing slash, and the server survives a reload.

### US-217 — Keep speech set up from an older version

As alice, I want what an older version knew about my speech service to carry over, so that upgrading doesn't ask me for it again.

Acceptance:

- An OpenRouter key saved by an older version shows as the OpenRouter service in Content Settings.
- The first Read Out Loud on a device asks before sending messages to OpenRouter, and continuing reads the message.

## Admin, moderation & hosting

### US-092 — Edit a space's profile

As admin, I want to keep a space's public details current, so that visitors see
the right thing first.

Acceptance:

- "Edit this Space" updates name, description, and icon, shows a success
  message, and the About page reflects the change.
- bob sees no edit controls on the same space.

### US-093 — Create roles and assign them

As admin, I want custom roles I can hand out, so that members' responsibilities
are visible.

Acceptance:

- "Manage Roles" creates a role with a label, description, and color, which then
  appears in the roles list; editing its label updates the list.
- Adding members to a role, or checking it under a member's "Edit roles", shows
  the role's badge on that member's card in the directory; unchecking removes
  the badge.
- Searching the directory for the role's name filters to members holding it.
- Deleting a role warns that members keep their space membership, and confirming
  removes it from the list; bob sees no "Manage Roles" option.
- A member's "Edit roles" in a space with no roles opens the roles list rather
  than ending there.

### US-094 — Invite people to a space

As admin, I want a shareable invite and a direct-add path, so that I can grow
the space.

Acceptance:

- "Invite Members" shows a QR code and a copyable link, and copying puts it on
  the clipboard.
- Where the relay supports it, "Add members" in the invite dialog opens a member
  search that adds someone straight into the member list.
- A room-scoped invite link carries both the space and that room's join code.

### US-095 — Remove, ban, and restore members

As admin, I want to take someone out of a space and reverse it later, so that I
can enforce membership.

Acceptance:

- Removing bob from his member card, after confirming, takes him out of the
  directory.
- Banning carol confirms with a success message and lists her under Banned
  Members instead of the active directory.
- Restoring her from that list returns her to the active member list.
- bob sees none of these controls on other members.

### US-096 — Moderate messages and posts

As a space, we want authors to remove their own content, everyone else to report
it, and admin to remove anything, so that moderation has a clear chain.

Acceptance:

- alice sees a delete option on her own article, message, or post; bob sees
  "Report Content" on hers instead, and reporting requires choosing a reason
  before it submits.
- admin sees a delete option on bob's message and on any member's article,
  thread post, or poll, even without being the author.
- Content admin deletes disappears for other viewers.

### US-097 — Work through the action-items queue

As admin, I want reports and join requests in one queue with a badge, so that I
don't have to go looking for them.

Acceptance:

- With nothing pending, the space menu shows no action-items badge; after bob
  reports a message or carol requests to join a closed room, admin sees a badge
  and an "Action Items (n)" count, which a non-admin never sees.
- The queue lists each report with its reported message and reporter, and each
  join request with the requester and target room.
- Accepting a join request adds that member to the room, and dismissing one
  clears it without granting membership.
- "Remove Content" on a report deletes the reported message and clears the item;
  dismissing clears the item and leaves the content alone.

### US-127 — Show a member only the controls their methods cover

As a space, we want each admin control gated on the management method behind it,
so that a member granted one method doesn't get an admin surface that only fails
when they use it.

Acceptance:

- On a space whose members hold `allowpubkey` alone, alice sees "Report Content"
  on bob's message and no delete, no "Edit Space" in the space menu, and no
  "More options" in the directory.
- She still sees "Action Items", which is the queue `allowpubkey` resolves.
- admin, who owns the relay and so holds every method, sees all three.

### US-130 — Share out admin permissions

As admin, I want to hand a member individual management permissions and see who
holds what, so that moderation is shared without handing anyone the whole relay.

Acceptance:

- "View Admins" in the directory's menu lists the space's owner and everyone
  holding assigned methods, each with a badge per permission they hold.
- Checking permissions under a member's "Edit permissions" puts them in that
  list, and unchecking those permissions takes them back out.
- A member given "List banned members" finds "Banned Members" in the directory
  menu they had no menu in before, and still no "View Admins".

### US-131 — Say where you are and find members on a map

As a member, I want to give a city, state or country on my profile and see where
the rest of a space is, so that I can find the people near me.

Acceptance:

- The location field on the profile form searches places by name, offers cities,
  states and countries, and publishes what was picked to kind 0.
- Choosing a city publishes a geohash with it; choosing a state or a country
  publishes the name alone, so nothing finer than the answer given goes out.
- The directory offers a map, pins every member who has a geohash with their
  avatar, and opens a pin's profile when it is clicked. A map with nobody on it
  says so.
- The directory's search narrows the map as it narrows the list.
- A member's card in the directory shows their location, so a state or a country
  is visible where the map cannot pin it.

### US-098 — Browse and create hosted spaces

As a space owner, I want to see the spaces I host and spin up new ones, so that
I can run a community without operating a relay.

Acceptance:

- With no hosted spaces, Settings › Hosting shows an empty state prompting
  creation; with some, each is listed with name, host, status badge, plan badge,
  and a Manage link.
- Creating a space with a name (which auto-fills the subdomain) on the free plan
  lands on the new space's admin page and adds it under "Your Spaces".
- Choosing a paid plan instead prompts for a payment method or an invoice
  immediately after creation.

### US-099 — Configure a hosted relay

As a space owner, I want to edit my relay's details and policies, so that it
behaves the way my community needs.

Acceptance:

- "Edit details" updates the relay's name and description on its detail card,
  and the activity feed lists the relay's creation event.
  The description renders as content, so a url in it is a link, and a long one
  is cut short behind "Read more".
- Toggling "Public read" on persists across a reload.
- On the free plan, the Blossom and LiveKit toggles are disabled with a "Not
  available on your current plan" explanation.
- bob, a member but not the owner, visiting the same admin url sees a "Not a
  Coracle-hosted space" card linking to Settings › Hosting.

### US-100 — Change a hosted relay's plan

As a space owner, I want to move between plans, so that I can pay for what I
need.

Acceptance:

- Selecting a paid plan from "Change plan" and saving updates the relay's plan
  badge.
- Upgrading with no payment method configured opens payment setup or an open
  invoice right after saving.
- Downgrading to free turns the plan-gated Blossom and LiveKit toggles off
  automatically.

### US-101 — Point a custom domain at a hosted relay

As a space owner, I want members to connect through my own domain, so that the
space carries my branding.

Acceptance:

- Saving a domain under "Manage" shows it on the relay card with a "Pending"
  badge and the DNS record to configure, whose copy button puts the target on
  the clipboard. A subdomain gets a CNAME; a bare domain, which DNS won't let
  take one, gets an ALIAS.
- "Verify DNS record" flips the badge to "Verified" once the backend reports it.
- The relay's displayed address then switches to the custom domain.

### US-102 — Pause a relay and settle the bill

As a tenant, I want to take a space offline temporarily and keep my account paid
up, so that hosting stays under my control.

Acceptance:

- "Deactivate" confirms with a warning about dropped connections and flips the
  status badge to inactive; "Reactivate" returns it to active.
- With an unpaid invoice, Settings › Hosting shows a banner whose "Pay now"
  opens a dialog with the amount and a Lightning QR code and bolt11 string;
  "Check payment" after the backend reports it paid shows a confirmed state and
  the banner disappears.
- Connecting a wallet through "Set up autopay" with an NWC url shows "Wallet
  connected" and marks Lightning as connected in the payment-methods list.
- Payment history lists past invoices with amount and billing period, most
  recent first.

### US-122 — Export and import a hosted relay's data

As a space owner, I want to take a copy of everything my relay holds and put
events back, so that I can keep a backup and move between hosts.

Acceptance:

- "Import / export data" in the relay actions menu opens a Relay data dialog,
  whose "Download events" downloads the relay's events as `<subdomain>.jsonl`.
- Importing a file reports how many events were stored and names the lines the
  relay refused.

## Notifications & navigation

### US-103 — See and clear unread indicators

As bob, I want unread activity marked where I'll see it, so that I know what to
check first.

Acceptance:

- After alice posts in a room bob hasn't opened, an unread dot appears on that
  room and on its space in his sidebar, without a reload.
- Opening the room clears its dot, and the dot stays cleared when he leaves the
  space.

### US-104 — Quiet a room or a whole space

As alice, I want to silence one noisy room or an entire space, so that I only
get pinged for what I care about.

Acceptance:

- Notifications in a room's details opens that room's dialog, with four levels:
  All, Mentions, Badges only and Off. Under each setting a line says what it
  does.
- A room at Off shows a muted-bell icon and its new messages raise no unread
  dot. A room at Badges only shows the icon too, but still raises a dot.
- Notifications in the space menu opens the space's dialog. A space at Badges
  only or Off shows a muted-bell beside its name.
- Changes in a dialog take effect when she saves them. Picking the level a room
  or space would get anyway removes its own setting when she saves.

### US-120 — Read what a notification says

As alice, I want a notification to say what was written, so that I can tell
from it whether the message is worth opening.

Acceptance:

- With push notifications on and the tab in the background, a reply from bob in
  a room alice is in raises one naming her as mentioned.
- Its body is the words bob wrote rather than the quote his reply is prepended
  with, and a url in it is named by its host instead of spelled out.

### US-136 — Be notified about messages and nothing else

As alice, I want notifications to be about what people say to me, so that a
space with busy boards does not buzz my phone all day.

Acceptance:

- With push notifications on and the tab in the background, a message from bob
  in a room alice is in raises one.
- A thread bob starts in the same room raises none, however much of it reaches
  her client.

### US-137 — Reach a thread from the inbox

As alice, I want an unread reply to a thread to lead me to the thread, so that
the inbox never drops me in a room chat to go looking for it.

Acceptance:

- A comment bob writes on a thread in a room alice belongs to leaves the room's
  inbox row showing the room's own last message.
- The row reads as that message's own words, so a reply shows what it says rather
  than the reference it opens with.
- The same comment counts toward the space's unread thread activity, and the
  thread it answers carries the unread dot on the threads board.

### US-105 — Land on the home page

As a new user, I want the home page to route me somewhere useful, so that I'm
never staring at a blank screen.

Acceptance:

- On a build with a configured platform space, the app opens that space, and
  the Home button at the top of the rail opens the dashboard. There the
  platform spaces are listed in place of hosting, and nothing offers to browse
  other spaces.
- With none configured, `/home` shows the dashboard.

### US-116 — Read the home dashboard

As alice, I want the home page to tell me what happened while I was away, so
that I don't have to walk every space to find out.

Acceptance:

- The Recent tab is one stream, newest first, holding a row per room and
  conversation that names the room and its space and shows the latest message, a
  row per space counting what it has waiting that isn't a message - threads,
  events, classifieds and the rest - and the replies and reactions to her own
  notes.
- A note carries the number of answers to it alone, so a reply to a reply does not add to the note the whole conversation hangs off.
- The stream is history rather than a queue, so a conversation she has read
  keeps its row and loses its unread dot.
- The stream spends its first second and a half as a spinner, so its rows are
  drawn once rather than rearranged as relays answer. The filters above it stay
  visible throughout.
- "You're all caught up" shows only while the stream holds nothing at all.
- Selecting a conversation opens it.
- Relay health checks name what is wrong and sit in their own panel beside the
  stream, or above it when the page is too narrow for two columns. Applying one
  opens a review naming the relays it adds and removes, and publishes nothing
  until it is confirmed.
- Hosting is offered whether or not she hosts a space: a shortcut to the hosting
  panel when she has one, an invitation to start one when she doesn't.

### US-117 — See notes from the people I follow

As alice, I want the home page to show what the people I follow have posted, so
that home is worth opening when nothing is waiting for me.

Acceptance:

- The Network tab lists notes from her follows, resolved through the relays
  those people publish to. A follow who is in none of her spaces reads the same
  way, replies included, since a note's replies are counted from the relay the
  note itself came from.
- The tab asks for them when she opens it rather than when the page loads, so
  landing on home costs nothing she did not ask for.
- A reply is counted on the note it answers and drawn underneath it, around a
  card for the note itself.
- The tab fills from the relays that answer. One that takes the connection and
  then says nothing does not hold it empty.

### US-141 — See replies and reactions to my own notes

As alice, I want replies, mentions and reactions from outside my spaces
gathered on the home page, so that answering somebody does not mean opening
another client.

Acceptance:

- What other people do to her own notes is in the Recent stream, among her
  rooms and conversations, rather than behind a tab of its own.
- Recent carries a badge while it holds something she has not read, and the
  badge goes down once the stream has drawn it.
- An entry is the note that was answered or reacted to, fetched whether or not
  it had already been loaded, with the replies to it shown underneath.
- An entry is drawn from the note the stream already holds, so the stream never
  shows a row with nothing in it while a note is found.
- Everything done to one note is one entry, so two people answering the same
  note do not fill the section, and an answer hours after the last one joins
  that entry rather than repeating the note under it.
- Every entry says why it is there: who replied, mentioned, reacted, reposted
  or zapped.
- An entry whose note is itself a reply links to the note it answers and to the
  root of its thread.
- An entry is drawn around a note, a comment or any other content item of hers, so a comment on her article and a reply to a comment of hers both reach the stream.
- A reply shown under an entry opens its own note when she clicks it.
- The stream holds notes and what was done to them, so a reaction to one of her
  room messages lights neither the stream nor its badge.
- Nothing a muted person does lights the stream or its badge.

### US-146 — Choose what the network feed includes

As alice, I want to say whether the network feed shows notes, replies or both,
so that a conversation I am not part of does not crowd out the posts I follow
people for.

Acceptance:

- The feed carries a button for notes and a button for replies, both on until
  she turns one off.
- Each button says how much of its type the feed holds, whether it is on or
  off.
- A reply in the feed is drawn under the note it answers, which the feed loads
  before it draws either, so it reads as more than half a conversation.
- An answer leaves the note it names where it was in the feed, so nothing she is
  reading moves under her.
- The feed draws as much as fills the screen and grows as she scrolls, rather
  than drawing everything it has loaded.
- Turning notes off leaves the replies and turning replies off leaves the
  notes.
- A feed nothing is left in says so rather than looking like it is still
  loading.
- Her choice survives a reload.

### US-145 — Choose which answers the activity stream shows

As alice, I want to say whether the activity stream shows replies, reactions
and zaps, so that the kind of answer I care about is not buried under the kind I
do not.

Acceptance:

- The stream carries a button per type, all of them on until she turns one off.
- Each button says how much of its type the stream holds, whether it is on or
  off.
- Turning a type off drops it from the entries and from the badge, and leaves
  every other type where it was.
- An entry nothing is left to say about is not drawn, and the stream says so
  rather than looking empty.
- Her choice survives a reload.

### US-152 — Leave my spaces out of the activity stream

As alice, I want to turn my spaces off in the activity stream, so that a busy
space does not bury what was meant for me.

Acceptance:

- The stream carries a Spaces button beside the answer types, on until she turns
  it off, saying how many rooms and spaces are behind it.
- Turning it off drops every room and space row and keeps her direct messages,
  since a direct message belongs to no space, and keeps the answers to her own
  notes.
- A stream holding nothing but spaces says they are filtered out rather than
  that she is caught up.
- Her choice survives a reload.

### US-144 — Mute somebody from their profile

As alice, I want to mute a person from their profile, so that I can act on a
post the moment it annoys me rather than going to look for a settings page.

Acceptance:

- The profile menu offers Mute User, on the preview modal and on the full
  profile page alike, and offers Unmute User once she has muted somebody.
- The mute item shows a spinner and takes no tap until the list is published,
  and the menu closes once it is rather than on the tap.
- A muted person's posts stay in the Network tab and read as a muted card, with
  Show anyway to open that one, and the people she has not muted are unaffected.
- The activity stream drops an entry drawn around a muted person's note as well
  as anything the muted person did.
- The Network tab carries an Interactions toggle beside Notes and Replies, in place of
  the Discover tab, which counts the notes her follows liked, reposted or zapped
  and folds them into the same stream, so a note she also follows is drawn once
  and counted under both. A mute drops none of them, since a muted person's
  answer still brings the note it named.

### US-172 — Keep a muted person's answers off the network and home

As alice, I want what a muted person answers to stay off my screen, so that
muting someone quiets the conversations they join as well as their own posts.

Acceptance:

- A muted follow's reply to a stranger's note leaves that note out of the
  Network tab, while an unmuted follow's reply to the same stranger still brings
  their note in.
- A muted person's zap on alice's note puts no "zapped this" in her activity
  stream, while an unmuted person's reaction to the same note still shows.

### US-133 — Keep the search relays that work

As alice, I want the search health check to leave alone the relays that do
support search, so that fixing it does not cost me the ones I chose.

Acceptance:

- The check reads each search relay's own metadata, so a relay that advertises
  search is never offered for removal, and neither is one whose metadata never
  arrives.
- A relay that answers and advertises no search is.

### US-147 — Choose the relays you publish to

As alice, I want to pick my own relays from the home page, so that I decide
where my notes go and where people can reach me.

Acceptance:

- The Network tab carries a relay settings button, where the relays it edits are
  the ones the feed reaches, and opening it lists the relays her relay list
  already names.
- A relay added from the picker appears in the list, and a relay removed from
  the list leaves it.
- The list is one list, so a relay she adds is both where she publishes and
  where other people send notes intended for her.

### US-106 — Share text into the app

As alice, I want to hand text to Flotilla and choose where it lands, so that I
can forward things from elsewhere.

Acceptance:

- Opening `/share` with text shows a Share dialog listing her rooms and
  conversations, searchable by name.
- Selecting a room and confirming navigates there with the shared text
  pre-loaded in the composer.
- The composer's content matches the text that was shared.

### US-151 — Share a note into a chat

As alice, I want to send a note out of my feed to one of my chats, so that I
can pass it on to the people who would want it.

Acceptance:

- "Share to Chat" on a note that belongs to no space opens the same picker a
  shared link does, listing her rooms and conversations.
- Choosing a conversation navigates there with the note staged above the
  composer.
- Sending posts the message with the note quoted in it.

### US-107 — Open a nostr link

As alice, I want npub and nevent links to resolve to the right thing, so that
shared links just work.

Acceptance:

- Copying an event's link from its info panel and navigating to that url opens
  the matching message.
- Navigating to a profile's npub url opens that person's profile.
- An unresolvable nostr link redirects to the app's home rather than showing a
  broken page.

### US-110 — See another space's unread activity from a phone

As bob on a phone, I want the bottom bar's space-menu button to tell me another
space wants attention, so that I don't have to leave the room I'm reading to
find out.

Acceptance:

- While bob has a room open, a message in a space he isn't in raises an unread
  dot on the space-menu button, matching the dot that space's row carries in
  `/spaces`.
- A message in another room of the space he's already in does not; that space's
  own room list carries it.
- Reading the other space takes the dot down.

### US-112 — See which threads are unread

As bob, I want the Threads dot to lead me to the thread that raised it, so that
the indicator is something I can act on rather than dismiss.

Acceptance:

- A thread alice posted raises an unread dot on the Threads nav item; one bob
  posted himself does not.
- Opening the list keeps the dot on alice's row, so he can tell which thread is
  new, and bob's row still carries none.
- Opening a thread takes its own row's dot down, and one he left alone keeps its
  dot.
- Each board card counts the unread threads under it, so a phone that hides the
  latest list still says which board to open.
- The nav item stays clear once he has opened the list, whether or not a thread
  under it is still unread.

### US-123 — Find a section whose newest item is old

As bob, I want a space to offer every kind of content it holds, so that a quiet
section is something I can reach rather than something I have to guess at.

Acceptance:

- A poll older than the window the space sync asks for still puts the Polls nav
  item on the menu, and opening it lists the poll.

### US-124 — Reach a badge raised by content the space doesn't have

As bob, I want a badge on a space to lead me to whatever raised it, so that an
indicator I can see is one I can clear.

Acceptance:

- A comment on a poll the space doesn't hold raises a dot on the space, and the
  Polls nav item carries the same dot once the space is open.
- Opening the list says there are no polls, and afterwards the space stops
  offering the section.

### US-132 — See a room whose newest message is old

As bob, I want a room nobody has spoken in for weeks to still tell me it has
something I have not read, so that a quiet room is not a room I forget.

Acceptance:

- A message two months old in a room bob has never opened raises a dot on the
  space, and the room carries the same dot once the space is open.

### US-143 — Keep a message in a bookmark folder

As alice, I want to file a message under a folder of my own, so that the things
worth keeping are somewhere I can find them again.

Acceptance:

- A message's menu offers a bookmark, and the bookmark lands under Uncategorized
  with no further prompt.
- The bookmarks page lists each folder with its contents, and a bookmark shows
  who wrote it and what it says.
- A bookmark moves into a folder of the user's own from its menu, leaving the
  folder it came from empty.
- A search above the list keeps the bookmarks whose text matches, and hides every
  folder left with nothing in it.
- Removing a bookmark from the page empties the folder it was in.

### US-185 — Hear about each room at the level it resolves to

As alice, I want a room's level to beat its space's and a space's to beat my default, so that I can quiet the places I don't care about and keep the ones I do.

Acceptance:

- Under a Mentions default, a plain message raises no notification and a message that tags alice does.
- A room set to All under a Mentions default, and a room set to All in a Badges only space, notify for every message.
- A space at Badges only notifies for nothing, mentions included, and keeps its rooms' unread dots.
- A space at Off notifies for nothing and puts no dot on the rail.

### US-186 — Save a room's notifications

As alice, I want the Notifications dialog to write only what I changed, so that saving costs nothing when nothing changed and a room follows its space unless I set it apart.

Acceptance:

- Saving the dialog with nothing changed closes it without writing the settings.
- A room set to the level its space already has keeps no setting of its own, so it follows the space when the space changes again (decision D7).

### US-187 — Save a notification level again after it failed

As alice, I want a save that no relay took to stay failed until one does, so that I am never left believing a level is saved when it isn't.

Acceptance:

- When every relay refuses the settings, the Notifications dialog stays open and says "Your changes weren't saved".
- Saving again sends the change again and reports the refusal again, rather than closing as though it were saved.

## Out of scope

Features the e2e suite cannot exercise, and what stops it.

**Lightning payments and wallets.** Sending a zap on a message, article, thread
post, comment, or note; contributing to a funding goal; connecting a wallet over
Nostr Wallet Connect; the wallet page's connection status and balance;
disconnecting a wallet; paying and receiving invoices. The harness mocks zapper
_discovery_ (Dufflepud's `/zapper/info`) and stands up a WebLN provider that
answers the connection handshake, but not the LNURL invoice callback, the
payment leg, or an NWC responder on a relay of its own. Existing zap receipts
can be seeded, so a zap total rendered on a message is testable; the
send-and-settle flow is not.

**Voice and video rooms.** Creating or joining a Voice room, the mic-preview and
device-picker dialog, mute/camera/screen-share controls, speaking indicators,
the video tile layout, the persistent call banner, and reconnect handling. The
LiveKit token endpoint is mockable, but the media itself is WebRTC negotiation
that the harness cannot intercept.

**Native push and badges.** OS push delivery over the web Notification API, FCM,
or APNs; tapping a push to jump to content; the first-chat push permission
prompt; the app-icon badge count and its settings toggle; the new-activity
chime. These need a real push subscription and service worker, or a Capacitor
plugin with no browser equivalent.

**Other native Capacitor surfaces.** Logging in with an Android NIP-55 signer
app; receiving an Android share intent; custom-scheme and universal deep links
dispatched by the OS; the native share sheet on a profile QR code; native
clipboard image paste; the Android video thumbnail poster; the iOS hosting
restriction. All are gated on a native platform the browser run never reports.

**Camera and QR scanning.** Scanning a bunker link or an NWC connection secret
with the device camera. Requires real `getUserMedia` hardware with no mock seam.

**Custodial (Pomade) accounts.** Email and password signup with its emailed
confirmation code, email login, one-time-code login, password reset, choosing
among accounts sharing an email, managing other sessions, and migrating from
custody to self-custody. All of it talks to the external Pomade signer network,
which has no mock seam; the harness only injects local-key sessions, and the
email option is hidden when `POMADE_SIGNERS` is unset.

**Card payments.** Paying a hosting invoice by card navigates to Stripe's
hosted checkout and is confirmed by a backend webhook. The Lightning path for
the same invoice is covered by US-102.

**External link-outs.** Self-hosted and third-party options on the
space-creation page, and the About page's source, blog, podcast and support
links. The harness blocks navigation off the app's origin, so nothing about the
destination is observable.

**Diagnostic log sending.** The privacy page's button that bundles client-side
logs into a DM to the platform's support contact. It targets a hardcoded pubkey
whose relays are not part of the sealed test network.

**A network read that fails.** Every relay a scenario declares answers, and a url the container
does not serve is answered by an empty relay rather than refused, so no spec can express a read
that fails. That leaves one invariant untested: a send whose reads fail before the message exists
must keep the text in the composer and say so, rather than clearing as though it went. It is the
shape of the bug that motivated US-108 — `@welshman/store`'s `load` rejects rather than resolving
empty, so a failure there aborts a publish before its publication is made and nothing reaches the
timeline to carry a status. Testing it needs a seam for making a relay unusable.

**Internals with no user-visible surface.** `ProfileFeed` and `ProfileLatest` components that no route reaches.
