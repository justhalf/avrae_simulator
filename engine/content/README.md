# English SRD 5.1 catalog

The simulator uses the 2014 rules. The three SRD 5.1 catalogs ship in [`dist/fixtures/`](../../dist/fixtures/).

| File | Contents | How the simulator loads it |
| --- | --- | --- |
| [`srd51-spells.json`](../../dist/fixtures/srd51-spells.json) | 319 spells with Dashboard JSON payloads | The browser installs the records into `workspace.spells`. |
| [`srd51-actions.json`](../../dist/fixtures/srd51-actions.json) | 50 combat and weapon actions, including Unarmed Strike | The browser installs the records into `workspace.automations`. The adapter also bundles the catalog. |
| [`srd51-monsters.json`](../../dist/fixtures/srd51-monsters.json) | 319 stat blocks in Avrae’s compendium schema | The adapter bundles the catalog for monster lookups and encounters. |

The [workspace installer](../../dist/js/srd-catalog.js) handles catalog upgrades. A host using [the worker alone](../../AUTOMATION_README.md) supplies its own spell and action records and character links. The browser installer also handles the separate ER `!addAttack` collection, which is outside the SRD counts.

Spell names, rules text, components, and other static fields come from the CC SRD 5.1 Markdown transcription, pinned below. Class membership is taken directly from the official PDF's spell lists, which corrects transcription differences such as Eldritch Blast's class.

The `automationCoverage` field describes individual records. The spell catalog has 5 `complete`, 35 `partial` and 279 `reference` entries. The action catalog has 42 `partial` and 8 `reference` entries. Choose legal targets and enforce range and components at the table. Partial spells describe additional manual steps in their cast embeds.

Monster action rolls cover straightforward weapon and spell-attack damage and direct save-for-half damage. Thirteen fixed two-attack Multiattacks compose their existing native attack nodes. Bandit Captain and Centaur also have melee and ranged routines. Use a single target for the routine or list a target for every attack in order. Stat-block text remains for alternative sequences, riders, movement, and alternate forms.

See [catalog attribution](../../dist/fixtures/srd51-attribution.txt) and the [CC BY 4.0 license](../../dist/fixtures/srd51-CC-BY-4.0.txt).

## Rebuild

Run commands from the repository root. To rebuild the spell and monster catalogs, follow these steps.

1. Obtain the [pinned Markdown transcription](https://github.com/palikhov/cc-srd5-1/tree/8319aa1c032f8f4c38321a6aeff118e90cdc66bd). Use its `cc-srd5.md` file. The script verifies its SHA-256 digest.
2. Download the [official CC SRD 5.1 PDF](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf). Its SHA-256 is `2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0`.
3. Extract the original PDF's text with Poppler and run the generator.

```sh
pdftotext -raw SRD_CC_v5.1.pdf srd51-raw.txt
python3 engine/content/build_srd51.py cc-srd5.md srd51-raw.txt
```

To rebuild the action catalog separately, run `python3 checks/build_srd_actions.py`. It uses the rules and weapon tables in [the generator](../../checks/build_srd_actions.py).

After changing actions or monsters, run `python3 engine/build.py` to refresh `dist/engine/simulator-adapter.zip`. The spell catalog stays in the browser fixtures. Run `npm test` to check the catalogs and packaged runtime.
