# XTB

**Ask for:** the account report from xStation as a `.zip` (or one `.xlsx` per account). Any period works: open
positions are always complete, only sales are limited to the period, so it should start at the last sync.

**Lots:** `python3 scripts/portfolio.py xtb EXPORT > lots.json`

- The cost in PLN is the position's value minus its profit, which is what XTB really charged, conversion included.
  Don't look up an exchange rate.
- In the file of a second account (IKE, IKZE), the Open Positions sheet carries the **main** account's number. The
  script takes the number from the other sheets; do the same if you ever read one by hand.
- It stops when the positions don't add up to the total XTB states. Don't work around that: the layout has changed.

**Between exports:** confirmations of executed orders come by email from `dailystatements@mail.xtb.com`. They show
that something was bought, on which account number and when. The attachments are locked with a password from the app
(Profil → Bezpieczeństwo → Hasło do dokumentów); never ask for it in a chat, ask for the export instead.
