# Experimental Amani Queen reader bridge

A local LINEJS 3.3.2 connection receives private-client read notifications. Amani Queen's Official Account sends greetings through the official push API with textV2 mentions. The read source remains unofficial; this is not a claim of LINE approval or reliable support. The root `.env` must contain the same Amani Queen channel access token as Deno Deploy. Deno Deploy must run the updated webhook with Deno KV attached and `SEEN_STORAGE=deno-kv`. The channel secret is still needed by the official webhook, but not by this local bridge.

## Optional group guard

Deploy the updated reader-link.js with Amani Queen first. Start the local process below and select a test group containing both accounts. Click Select group. As owner or mini admin, send the displayed `/reader link CODE` alone in that group. Wait for Linked users. Send `/guard on`, check with `/guard status`, and stop with `/guard off`. Each controlling admin must pair. Seen mode is independent.

While connected, the second account watches for removal, invitation and settings events. Amani Queen posts a group alert at most once per category per minute. Try changing the test group name and restoring it. Event delivery depends on the unofficial client. By default, this only alerts. For experimental automatic removal, the main owner must use the pairing code with a real mention for each member, then send /guard enforce in the group. Use /guard alerts to return to alerts alone. Unlinked actors, failed checks and admin actions only trigger alerts. Removal happens after the event and cannot restore the victim. The unofficial client may be suspended. Repeat pairing and /guard on in each group. Switching groups leaves previous guards running and resets only the reader. Stop all groups or restart to clear every guard.

From the repository root:

```powershell
npm install --prefix experiments/reader
npm start --prefix experiments/reader
```

Open the localhost URL, log in with the reader account by QR, select a group containing Amani Queen, and click Select group. Send commands from your Amani Queen owner or mini-admin account in that group:

- Copy the `/reader link CODE` command displayed after selecting the group. Add a real `@person` mention to link each reader once per local session. Wait for Amani Queen's `Linked users` confirmation.
- `/amani seen on`: Amani Queen sends the opening message and starts a reader session.
- `/amani seen off`: stop and clear the list.
- `/amani seen list`: show linked readers with up to 20 mentions.
- `/amani seen status`: show whether actual read notifications were confirmed.

Only current Amani Queen owner/mini-admin accounts can control reader mode. Only the main owner can appoint mini admins. Pairing requires a random code from the local page. Commands are matched against Amani Queen's verified webhook by message ID or an exact server timestamp plus SHA-256 of the complete command. Ambiguous matches fail closed. Mentioned users are matched by exact mention positions. Subsequent commands must match the already-linked sender and group. Names and similarities between IDs are never used to guess a match. Unknown readers are counted in local diagnostics without sending incorrect mentions.

Only a fresh NOTIFIED_READ_MESSAGE for the selected group covering the private connection's `/amani seen on` command ID or newer triggers Hey @Name, once per reader per session, capped at 100 readers. The Official Account's outgoing ID is not compared with private read watermarks. The logged-in account is excluded. Ordinary messages and activation commands never themselves trigger greetings. Repeated ON requires OFF first. Failed greetings remain recorded to prevent repeated sends.

For verification, keep a linked person outside the group, send `/amani seen on` as an Amani Queen admin, then have that person open Amani Queen's new message without typing. Check both the local read count and Amani Queen's actual greeting. The logged-in reader account cannot detect its own reads; use a separate observer account. An absent notification is inconclusive, not proof that nobody read a message.

The login session, identity links and reader lists stay in memory. Restarting requires QR login and relinking users. Stop with Ctrl+C. The companion must keep running locally; it is not deployed to Deno Deploy. Selected-group messages are inspected for reader commands without retaining conversation text. Diagnostics never expose credentials or message content.

Amani Queen indexes only explicit `/reader` commands for ten minutes in Deno KV, storing sender/group IDs and mention positions without text. The read-only resolver requires a timestamped, domain-separated HMAC using the channel access token and rechecks admin roles on every lookup. An unauthorized user cannot establish the group link or link other people; their own `/reader link` can identify only themselves once the group is linked.

Read notifications reached the local probe. The initial bridge failed at cross-API command lookup before activation. The revised pairing-code and timestamp matching still needs a live end-to-end test confirming pairing and Amani Queen's actual greeting. Automated checks cover differing API IDs, exact timestamps, ambiguous matches, authenticated identity matching, mentions, authorization, duplicates, and stopping pending greetings. They do not prove live support. `node experiments/reader/check-amani.mjs` validates credentials, mention syntax and the deployed resolver without sending group messages. Official push messages use the account's message allowance.

Sources:
- https://github.com/evex-dev/linejs
- https://github.com/evex-dev/linejs/blob/main/packages/linejs/client/login.ts
- https://github.com/evex-dev/linejs/blob/main/example/_event/talk-class.ts
- https://developers.line.biz/en/reference/messaging-api/#text-message-v2
