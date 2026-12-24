# AERO Bank: demo mobile app

A mini-bank for the defense demo: sign-in, balance, transfers, purchases and
history. Every payment is checked by the AMLens anti-fraud system. The app is
not published anywhere: it runs on a phone through Expo Go.

```
phone (Expo Go) --Wi-Fi--> bank-service on the laptop :8090 --HTTPS--> AMLens in the cloud
```

## Run on a phone

1. Start the bank: `node scripts/bank.mjs` from the repository root (setup in
   [bank-service](../backend/services/bank/README.md)).
2. In another terminal, from `mobile/`: `npm ci` (once), then `npm start`.
3. Install **Expo Go** from the App Store or Google Play. The laptop
   (`npx expo login`) and Expo Go must be signed in to the same Expo account.
4. Connect the phone to the same Wi-Fi and scan the QR code: with the camera
   on iPhone, inside Expo Go on Android.

The app finds the bank by itself: it uses the laptop address it was loaded
from, port 8090. For another address, start with
`EXPO_PUBLIC_BANK_URL=http://192.168.1.70:8090`. Tunnel mode
(`expo start --tunnel`) needs this variable.

## If something fails

| Problem | What to do |
|---|---|
| The QR code opens nothing | Allow ports 8081 and 8090 for private networks in Windows Firewall. Many university networks isolate devices: use a phone hotspot |
| "Нет связи с банком" | Open `http://<laptop>:8090/readyz` in the phone browser. No answer means the bank is stopped or port 8090 is closed |
| "Project is incompatible with this version of Expo Go" | Expo Go supports one SDK at a time, this project is on **SDK 58**. Android: install that build from [expo.dev/go](https://expo.dev/go). iPhone: upgrade the project |

The gear floating over the app is Expo Go's own button, not part of the bank.
Drag it aside or turn it off in the Expo Go menu (shake the phone).

Before the defense, turn off automatic updates of Expo Go: when SDK 59 is
released, the new version will not open this project.

## Sign-in

The phone remembers its customer (phone, name and PIN length, never the PIN),
so every next start asks only for the PIN. "Войти в другой аккаунт" forgets
the customer. Five wrong PINs lock the sign-in for 15 minutes.

## Demo

| Action | Result |
|---|---|
| Transfer 5 000 ₸ | Approved at once |
| Transfer 600 000 ₸ | «На проверке»; after the analyst approves it in the console, the status changes by itself |
| Pay 600 000 ₸ to Casino | Rejected, the money stays |

Use fresh customers: returning money to its sender and many payments in ten
minutes also trigger rules.

## Development

`npm run typecheck`, `npm test`. The app has its own dark violet
look, separate from the console: colours and sizes are in `src/theme.ts`, the
background, card and seal in `src/ui/art.tsx`, icons in `src/ui/Icon.tsx`. The
font is Montserrat because Poppins has no Cyrillic.
