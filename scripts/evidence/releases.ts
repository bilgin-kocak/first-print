/** The estimates in the committed BEA documents, as the evidence is compared with them. */
import { type BeaIndexFile, paths, readJson } from "@first-print/watcher";
import type { Release } from "../feed-history";

export const releases: Release[] = readJson<BeaIndexFile>(paths().beaIndex).entries.flatMap(
  ({ file, extraction: x }) =>
    x.ok
      ? [
          {
            file,
            period: x.period,
            label: x.label,
            figure: (Number(x.value) / 10).toFixed(1),
            released_at: x.released_at,
          },
        ]
      : [],
);
