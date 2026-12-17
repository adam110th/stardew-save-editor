# Stardew Valley Save Editor

A browser-based editor for Stardew Valley saves. [Open the hosted editor](https://adam110th.github.io/stardew-save-editor/).

## Features

- Character details, money, skills, professions, mastery and appearance preview.
- Relationships, events, cooking/crafting recipes, quest journals and Qi orders.
- Vanilla Perfection diagnostics, multiplayer category contributions and saved
  achievements with supported requirement checks, plus shipping and fishing collection count editing.
- Existing-child names, appearance, hats and age/development stage, with linked
  friendship and gift-history preservation.
- Inventory/equipment editing, item selection, actual backpack sizes and transfers.
- Storage search, multiple-item transfers, bulk quality, Organize and supported
  chest conversions. Organize keeps stacks separate.
- Farm settings, date/weather editing, buildings, animal editing and adoption.
- Existing pets’ names, shared friendship points and cat/dog/turtle appearances.
- Community Center/remixed bundles, Joja projects and explicit theater progression.
- Farmhand reassignment, change review, grouped Undo/Redo, import/export and original
  save backups.
- A guided walkthrough for rebuilding remembered progress in a new farm save.

## Using the editor

Keep a separate copy of the entire save folder before editing. Choose the main
farm save, make your edits, review the changes, then export and replace that file
with the game closed. A download does not automatically update the game's save.

The [save guide](SUPPORT.md) explains file selection, desktop/iOS/Android locations,
review and Undo, downloading/replacement, browser backup limits and troubleshooting.

## Compatibility

V2 accepts saves tagged **Stardew Valley 1.6.x**; older versions are rejected.
Recognized saved fields can be edited, while unfamiliar or ambiguous data may be
read-only. Modded-save support is not guaranteed.

PlayStation 4 saves (including the PS4 version played on a PS5) can be edited once
they are decrypted; see [PlayStation saves](#playstation-saves). Other consoles'
saves are not supported. Browser file access and save replacement depend on the device and operating system;
see the [save guide](SUPPORT.md) for platform instructions.

## PlayStation saves

Browsers cannot decrypt PlayStation saves, so decryption and encryption happen on
[GarlicSaves](https://garlicsaves.com), and the editor handles everything in between.
You need a USB drive formatted as FAT32 or exFAT.

1. **Export the save to USB.** Close Stardew Valley, plug in the USB drive, then:
   - **PS5:** Settings → Saved Data and Game/App Settings → Saved Data (PS4) →
     Upload or Delete from Console Storage → Copy to USB Drive. Select
     Stardew Valley, tick its save, and choose **Copy**.
   - **PS4:** Settings → Application Saved Data Management → Saved Data in System
     Storage → Copy to USB Storage Device. Select Stardew Valley and copy its save.

   The drive now holds `PS4/SAVEDATA/<account ID>/CUSA26625/` containing two files:
   `SAVEDATA00` and `SAVEDATA00.bin`. Copy that whole folder to your computer and
   keep it as your backup until the edited save loads.

2. **Decrypt it on GarlicSaves.** On [garlicsaves.com](https://garlicsaves.com),
   choose to decrypt and upload **both** `SAVEDATA00` and `SAVEDATA00.bin` from
   that folder. If the site asks for details, drop the encrypted folder on the
   editor's **PlayStation 4 save** panel first: it shows the title ID, key set and
   account ID.
3. **Save the decrypted ZIP locally.** Download the ZIP GarlicSaves returns, for
   example `Stardew_Valley_CUSA26625_dec-….zip`. You don't need to unzip it.
4. **Edit it in the editor.** Open the [hosted editor](https://adam110th.github.io/stardew-save-editor/)
   and drop the decrypted ZIP on the **PlayStation 4 save** panel, or use
   **Choose ZIP**. Every farm on the console is in this one save; pick yours by
   its name, creation date, gold and in-game date, then choose **Edit**. Make your
   changes and choose **Download for PS4**. The download,
   `Stardew_Valley_CUSA26625_<farm>_edited.zip`, has your farm replaced and every
   other farm and file unchanged.
5. **Encrypt it again on GarlicSaves.** Choose to encrypt, upload the
   `…_edited.zip`, and give the account ID from step 2 if asked. Download the
   encrypted result.
6. **Copy it back to the console.** Put the encrypted `SAVEDATA00` and
   `SAVEDATA00.bin` on the USB drive in the same `PS4/SAVEDATA/<account ID>/CUSA26625/`
   folder they came from, replacing the old ones. Check the folder name first:
   the encrypted ZIP from GarlicSaves has its own `PS4/SAVEDATA/<folder>/CUSA26625/`
   folders, and `<folder>` may be your account ID with its bytes reversed (for
   example `99fa19004f28c221` instead of `21c2284f0019fa99`). Use the folder
   name from your step 1 backup, not the one in the ZIP. If the name is wrong,
   the console won't show the save on the USB drive. Then:
   - **PS5:** Settings → Saved Data and Game/App Settings → Saved Data (PS4) →
     Copy or Delete from USB Drive → select the save → **Copy**.
   - **PS4:** Settings → Application Saved Data Management → Saved Data on USB
     Storage Device → Copy to System Storage.

   Confirm the overwrite, then start the game and load the farm.

If you have PlayStation Plus, the console may sync an older cloud save over the
edited one; turning off automatic upload for Stardew Valley until you've checked
the edit avoids that. The [save guide](SUPPORT.md#playstation-4) has more detail,
including other decryption tools for jailbroken consoles.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, tooling and validation.

## Legal

This project uses Stardew Valley assets owned by ConcernedApe under Fair Use;
those assets are not covered by this project's license. See [LICENSE.md](LICENSE.md).
