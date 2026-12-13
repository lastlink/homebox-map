# Scripts

Run from anywhere: each script finds the repo root itself.

## dev

| Script            | Platform     | Called by                                             | What it does                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `homebox.ts`      | any (Docker) | `npm run homebox:up`, `homebox:down`, `homebox:reset` | Starts or stops the local HomeBox and its proxy (`dev/docker-compose.yml`); writes `dev/.env` on first run. `reset` deletes the local data                                                                                                                                                                                                         |
| `seed.ts`         | any          | `npm run seed`                                        | Adds a map to the local HomeBox from a floor plan file (`dev/floorspace.yml`, `--floorplan`, `--name`): its size, floor plan picture (PNG, plus its SVG source), racks with their boxes and levels, and sample bins, and `Map:` links in descriptions (`--map-url`); `--dry-run` lists them only. Only adds, and refuses any address but localhost |
| `smoke-docker.ts` | any (Docker) | `npm run docker:smoke`                                | Builds the map's image, runs it beside a throwaway HomeBox, and checks the page, a test account signing in, the seed and live updates through it; removes it all unless `--keep` (`--down` removes a kept one)                                                                                                                                     |
| `floorPlanMap.ts` | any          | `seed.ts`, `smoke-docker.ts`                          | A map as the seed writes it, from a floor plan file and an `areas.yml` beside it; draws the plan as SVG and PNG                                                                                                                                                                                                                                    |

## version

| Script                        | Platform              | Called by                                          | What it does                                                                                                                             |
| ----------------------------- | --------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `generateVersion.sh` / `.ps1` | Linux, macOS, Windows | manual                                            | Runs GitVersion 6, applies `versionRules`, writes `version-<version>.txt` in the repo root. Read-only apart from that file               |
| `versionRules.sh` / `.ps1`    | any                   | sourced by `generateVersion`                       | The version rules: `main` is MAJOR.MINOR.(tag patch + merges since the tag); a branch adds its own commits to that patch. Never a suffix |
| `updateVersion.sh` / `.ps1`   | any                   | manual                                            | Stamps `package.json` with the version from `version-*.txt`. Changes `package.json`                                                      |

MAJOR and MINOR change only by tagging `main` (`git tag -a 0.1.0 -m 0.1.0`). GitVersion is a .NET tool:
`dotnet tool install -g GitVersion.Tool --version 6.8.2`. In Git Bash, run `generateVersion.sh` with
`MSYS2_ARG_CONV_EXCL="/output"` so GitVersion's `/output json` argument is not turned into a path.
