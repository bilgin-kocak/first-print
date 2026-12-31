# Evidence

Who already pays on official figures, and what happened when a figure had more than one version. Every number and quotation below is kept in `fixtures/` with its address and the time it was read. `pnpm fetch:evidence` reads them again, except for four sources whose sites don't allow scripts: the London judgments, a guide of the US statistics agency, a headline of the US Social Security Administration and the rule of the US hurricane insurance. Nobody quoted here uses First Print.

- [Two evenings in Paris](#two-evenings-in-paris)
- [A storm is measured twice](#a-storm-is-measured-twice)
- [Bets on the weather](#bets-on-the-weather)
- [A revision often changes an answer that was already paid](#a-revision-often-changes-an-answer-that-was-already-paid)
- [Market terms already say that later revisions don't count](#market-terms-already-say-that-later-revisions-dont-count)
- [In 2000 one correction had two answers](#in-2000-one-correction-had-two-answers)
- [In 2025 a market settled before its number existed](#in-2025-a-market-settled-before-its-number-existed)
- [In 2023 a revision threw off a live contract](#in-2023-a-revision-threw-off-a-live-contract)
- [It has already been to court](#it-has-already-been-to-court)
- [The rule is usually a sentence](#the-rule-is-usually-a-sentence)
- [A feed gives the latest number, not the estimate](#a-feed-gives-the-latest-number-not-the-estimate)
- [Who builds markets on Stellar, and what Chainlink's feeds give them](#who-builds-markets-on-stellar-and-what-chainlinks-feeds-give-them)

## Two evenings in Paris

People bet on Paris's highest temperature of the day on Polymarket. Until April 18, 2026 it paid on the highest half-hourly report of Charles de Gaulle airport, and since then on Le Bourget's. On two evenings that month the thermometer at Charles de Gaulle rose by three degrees or more from one report to the next, and soon fell back. The jump became the day's high:

<!-- BEGIN generated:paris -->

| Paris time | Temperature | The airport's report |
|---|---|---|
| Apr 6, 2026, 18:00 | 18 °C | `LFPG 061600Z 07008KT CAVOK 18/M01 Q1025 NOSIG` |
| Apr 6, 2026, 18:30 | 18 °C | `LFPG 061630Z 07008KT CAVOK 18/M00 Q1025 NOSIG` |
| Apr 6, 2026, 19:00 | **21 °C** | `LFPG 061700Z 06009KT CAVOK 21/03 Q1024 NOSIG` |
| Apr 6, 2026, 19:30 | 20 °C | `LFPG 061730Z 07008KT CAVOK 20/04 Q1024 NOSIG` |
| Apr 6, 2026, 20:00 | 19 °C | `LFPG 061800Z 06008KT CAVOK 19/04 Q1024 NOSIG` |
| Apr 6, 2026, 20:30 | 15 °C | `LFPG 061830Z 06008KT CAVOK 15/05 Q1024 NOSIG` |
| Apr 15, 2026, 20:30 | 17 °C | `LFPG 151830Z 21007KT 190V270 9999 FEW032 BKN078 17/10 Q1019 NOSIG` |
| Apr 15, 2026, 21:00 | 16 °C | `LFPG 151900Z 21008G22KT 190V300 9999 FEW033 BKN078 16/10 Q1019 NOSIG` |
| Apr 15, 2026, 21:30 | **22 °C** | `LFPG 151930Z 21008KT 9999 FEW035 BKN076 22/11 Q1020 NOSIG` |
| Apr 15, 2026, 22:00 | 16 °C | `LFPG 152000Z 19007KT 9999 FEW014 BKN076 16/10 Q1020 NOSIG` |
| Apr 15, 2026, 22:30 | 16 °C | `LFPG 152030Z 19007G18KT 150V240 CAVOK 16/11 Q1020 NOSIG` |
| Apr 15, 2026, 23:00 | 16 °C | `LFPG 152100Z 21008KT CAVOK 16/11 Q1020 NOSIG` |

| Day | Highest report | Polymarket paid on | Paid at | Volume shown | The weather service's official record |
|---|---|---|---|---|---|
| Apr 6, 2026 | 21 °C | [21 °C](https://polymarket.com/event/highest-temperature-in-paris-on-april-6-2026) | 2026-04-07 00:44 UTC | $778,403 | **17.8 °C** |
| Apr 15, 2026 | 22 °C | [22 °C](https://polymarket.com/event/highest-temperature-in-paris-on-april-15-2026) | 2026-04-16 00:04 UTC | $590,527 | **18.9 °C** |

- **The rule.** “Any revisions to temperatures recorded after data is finalized for this market's timeframe will not be considered for this market's resolution.”
- **NPR** wrote on [2026-04-24](https://www.gpb.org/news/2026/04/24/french-police-probe-suspected-weather-device-tampering-after-odd-polymarket-bet): “The trader bet $119 that the weather in Paris on April 15 would jump past the equivalent of 64 degrees Fahrenheit.” “After the temperature climb was logged, the trader netted $21,398 in profit.” “The French weather service, Météo-France, told NPR a complaint had been filed with airport police about possible tampering with its equipment.”
- **Decrypt** wrote on [2026-04-23](https://decrypt.co/365276/french-weather-agency-alerts-police-to-sensor-interference-after-35k-polymarket-payouts): “spiked by more than three degrees Celsius before snapping back to normal within minutes, French broadcaster BFMTV reported”
- **All other days.** The record's day runs from 6:00 to 6:00 UTC. With the reports cut the same way, 654 days from Jan 1, 2025 to Dec 29, 2026 have one for every half hour. On 541 of them the highest report is the record's number, rounded. On 111 the record rounds to the next degree, and is never more than 1.2 degrees away. The other 2 are the days above.
- **By the calendar day** in Paris, as Polymarket and `REPORTS` go, the two give the same degree on 509 of 644 days. On 11 days, the two above among them, they are more than 3 degrees apart, because a warm night can belong to another day in the record.

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-31 13:01 UTC: [`fixtures/markets/paris.json`](../fixtures/markets/paris.json), [`fixtures/paris/index.json`](../fixtures/paris/index.json). The reports come from [Iowa State University's archive](https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=LFPG&data=metar&sts=2025-01-01T06:00Z&ets=2026-12-31T06:00Z&format=onlycomma), and the record is Météo-France's [daily climate data](https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes), under the Licence Ouverte 2.0. Comparing the two is our own work._

<!-- END generated:paris -->

- **Two official numbers.** The airport's report is out within minutes and in whole degrees, so a market can pay the same night. The official record is a table of Météo-France's, which comes out anew every morning, in tenths of a degree. It gives each number a quality code, and both of these have code 1: [validated, by an automatic check or by a climatologist](https://meteofrance.s3.sbg.io.cloud.ovh.net/data/synchro_ftp/BASE/QUOT/Q_descriptif_champs_RR-T-Vent.csv). Either number can be the right one to use, as long as the contract says which one it means.
- **What we don't know.** The sources above say that tampering was suspected and that a complaint was filed. We found no report of how it ended.
- **On First Print** the first number is `Label(REPORTS)` or `FirstPrint`, and the second is `Label(RECORD)`. [Settle a bet on April 15 by both](https://bilgin-kocak.github.io/first-print/), or see [the two that we settled](EXAMPLES.md#a-bet-on-both-numbers-of-a-day).

## A storm is measured twice

When a hurricane comes ashore, the US National Hurricane Center gives its central pressure in a bulletin at once. Its final report comes months later and can say something else. Insurance and aid that pay by a storm's strength have to choose between a figure that is fast and one that is final. Real programs have chosen in three ways:

<!-- BEGIN generated:payouts -->

| Who pays by a storm's strength | Which figure counts | What happened | On First Print |
|---|---|---|---|
| **Mexico's bond** of $100 million | The center's **final report** | The report came 101 days after Hurricane Patricia, and the bond paid $50 million by it. By the first evening's figure it would have paid all of it ([below](#the-bond-that-waited)) | One version: `Label(REPORT)` |
| **Jamaica's bond** of $150 million | It paid **before the final report** was out | “Category 5 hurricane Melissa hit Jamaica on October 28, 2025, triggering a full payout of $150 million.” “Jamaica received the funds on December 1, 2025 and the bond was fully redeemed.” That is 34 days after the landfall ([World Bank](https://thedocs.worldbank.org/en/doc/401877c87631461af8ad227793affc5f-0340012025/original/Case-Study-Jamaica-2024-Cat-Bond.pdf)) | One version: `FirstPrint` |
| **US hurricane insurance for farmers**, with $960 million paid for the storms of 2024 ([USDA](https://www.rma.usda.gov/node/7549)) | The **first data, and later data can only add** | “Once counties are listed by RMA, they will not be removed even if later data indicates they did not meet the County Loss Trigger.” ([Endorsement 27-HIP-WI, section 8(d)](https://www.rma.usda.gov/sites/default/files/2026-04/Hurricane-Insurance-Protection-Wind-Index-Endorsement-27-HIP-WI.pdf)). In March 2025 it [added 12 counties](https://www.rma.usda.gov/node/7425) for Hurricane Helene of 2024 | Both versions: the first one that reaches the line pays, and no later one takes it back |

**Aid is paid on Stellar already.** “In December 2022, UNHCR launched a blockchain-based cash assistance program in Ukraine using the Stellar Aid Assist platform.” “By year two, UNHCR had disbursed USD 4.6 million to 2,500 households.” ([CALP Network](https://www.calpnetwork.org/wp-content/uploads/2026/09/Stablecoins-in-humanitarian-cash-transfers-finalF.pdf))

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-31 05:03 UTC: [`fixtures/cases/mexico-storm-bond-2015.json`](../fixtures/cases/mexico-storm-bond-2015.json), [`fixtures/cases/jamaica-storm-bond-2025.json`](../fixtures/cases/jamaica-storm-bond-2025.json), [`fixtures/cases/aid-on-stellar.json`](../fixtures/cases/aid-on-stellar.json). The insurance rule is in [`fixtures/rules/us-hurricane-insurance.json`](../fixtures/rules/us-hurricane-insurance.json), read on 2026-12-31. None of them uses First Print._

<!-- END generated:payouts -->

First Print keeps both figures, so [one contract can pay on both](EXAMPLES.md#storm-aid-in-parts): a part of the money on the evening of the storm, and the rest on the final report. The center posts no hash of its documents, so its figures are attested-only.

### The bond that waited

Mexico had insured itself against hurricanes with a bond. If the central pressure of a storm inside its zone fell far enough, the bond's investors lost their money and Mexico received it. On the evening of October 23, 2015, Hurricane Patricia came ashore, and the center's two figures stood on different steps of the bond:

<!-- BEGIN generated:storm -->

| Document | Date | Pressure at landfall | What the bond would pay Mexico by it | On the live oracle, attested-only |
|---|---|---|---|---|
| [The bulletin that evening](https://www.nhc.noaa.gov/archive/text/TCUEP5/2015/TCUEP5.201510232328.txt) | 2015-10-23 | **920 mb** | $100 million | `UPDATE` in [`825599bfc7…`](https://stellar.expert/explorer/testnet/tx/825599bfc78f3c7fe001742ac1e63ce40a07a7d8fcd039f22a528a3dfc59bb08) |
| [The center's final report](https://www.nhc.noaa.gov/data/tcr/EP202015_Patricia.pdf) | 2016-02-01 | **932 mb** | $50 million, and **it did** | `REPORT` in [`fb4b02f3a8…`](https://stellar.expert/explorer/testnet/tx/fb4b02f3a8b2cea4c6dacb485fcecd660d0e509d31eec9d92ca94dcaece76628) |

- **The steps.** “The parametric trigger for the $100m of MultiCat Mexico Class C tranche of notes states that if a storm travels into the defined parametric zone with a minimum central pressure of less than or equal to 920mb, then the $100m tranche would be a total loss.” “A storm with pressure greater than 920mb, but less than or equal to 932mb would cause a 50% loss of principal to the tranche, so $50m.” ([Artemis, 2015-10-24](https://www.artemis.bm/news/multicat-mexico-cat-bond-faces-hurricane-patricia-loss-but-how-much/))
- **The version.** “The cat bond calculation agreement for the MultiCat Mexico 2012 Class C notes specifies that the final assessment, of whether the cat bond notes are triggered, will be based on the data released by the NHC in its post event tropical cyclone reports using the ‘best track’ data analysis it provides.” (the same article)
- **If the report had come too late.** “Apparently there was a time limit on this and that time period was not far off its end point, after which the original reported NHC data from hurricane Patricia at the time of landfall would have been the fall back.” ([Artemis, 2016-02-09](https://www.artemis.bm/news/multicat-mexico-2012-class-c-cat-bond-notes-officially-a-50-loss/))
- **The payment.** “In 2015, when Mexico was hit by Hurricane Patricia, the second-most intense tropical cyclone on record worldwide, it received a US$50 million payout.” ([World Bank](https://documents1.worldbank.org/curated/en/799241548872273775/insuring-the-philippines-against-natural-disasters-case-study.pdf))

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-31 05:03 UTC: [`fixtures/cases/mexico-storm-bond-2015.json`](../fixtures/cases/mexico-storm-bond-2015.json). The center's documents are in [`fixtures/storms`](../fixtures/storms)._

<!-- END generated:storm -->

- **Nothing went wrong here, because the terms named the version.** They named the final report, and said what counts if it comes too late. On First Print the first rule is `Label(REPORT)`. The second is a fallback date like the one in [the note](EXAMPLES.md#a-gdp-linked-note).
- **You can ask the live oracle both ways** in [Try it](https://bilgin-kocak.github.io/first-print/more.html#ask=NHC_LANDFALL_MB/2015220).

### How often the final report differs

<!-- BEGIN generated:landfalls -->

**19 of 25** major hurricanes that came ashore from 2015 to 2025 have another pressure at landfall in the final report than in the first bulletin. For 15 the final figure is higher, so the storm was weaker than first said, and for 4 it is lower. Half of the 25 differ by 1 mb or less. These 9 differ by 3 mb or more:

| Hurricane | Came ashore | First bulletin | Final report | Difference |
|---|---|---|---|---|
| Patricia, near Playa Cuixmala, Mexico | 2015-10-23 | [920 mb](https://www.nhc.noaa.gov/archive/text/TCUEP5/2015/TCUEP5.201510232328.txt) | [932 mb](https://www.nhc.noaa.gov/data/tcr/EP202015_Patricia.pdf) | **+12 mb** |
| Otis, in Acapulco, Mexico | 2023-10-25 | [923 mb](https://www.nhc.noaa.gov/archive/text/TCUEP3/2023/TCUEP3.202310250626.txt) | [929 mb](https://www.nhc.noaa.gov/data/tcr/EP182023_Otis.pdf) | **+6 mb** |
| Grace, near Tecolutla, Mexico | 2021-08-21 | [962 mb](https://www.nhc.noaa.gov/archive/text/TCPAT2/2021/TCPAT2.202108210557.txt) | [967 mb](https://www.nhc.noaa.gov/data/tcr/AL072021_Grace.pdf) | **+5 mb** |
| Melissa, near New Hope, Jamaica | 2025-10-28 | [892 mb](https://www.nhc.noaa.gov/archive/text/TCUAT3/2025/TCUAT3.202510281701.txt) | [897 mb](https://www.nhc.noaa.gov/data/tcr/AL132025_Melissa.pdf) | **+5 mb** |
| Milton, at Siesta Key, Florida | 2024-10-10 | [954 mb](https://www.nhc.noaa.gov/archive/text/TCUAT4/2024/TCUAT4.202410100030.txt) | [958 mb](https://www.nhc.noaa.gov/data/tcr/AL142024_Milton.pdf) | **+4 mb** |
| Erick, near Santiago Domingo Armenta, Oaxaca, Mexico | 2025-06-19 | [950 mb](https://www.nhc.noaa.gov/archive/text/TCPEP5/2025/TCPEP5.202506191137.txt) | [954 mb](https://www.nhc.noaa.gov/data/tcr/EP052025_Erick.pdf) | **+4 mb** |
| Maria, near Yabucoa, Puerto Rico | 2017-09-20 | [917 mb](https://www.nhc.noaa.gov/archive/text/TCUAT5/2017/TCUAT5.201709201034.txt) | [920 mb](https://www.nhc.noaa.gov/data/tcr/AL152017_Maria.pdf) | **+3 mb** |
| Willa, near Palmito del Verde, Sinaloa state, Mexico | 2018-10-24 | [965 mb](https://www.nhc.noaa.gov/archive/text/TCUEP4/2018/TCUEP4.201810240104.txt) | [968 mb](https://www.nhc.noaa.gov/data/tcr/EP242018_Willa.pdf) | **+3 mb** |
| John, near Marquelia, Guerrero, Mexico | 2024-09-24 | [959 mb](https://www.nhc.noaa.gov/archive/text/TCUEP5/2024/TCUEP5.202409240322.txt) | [956 mb](https://www.nhc.noaa.gov/data/tcr/EP102024_John.pdf) | **−3 mb** |

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-31 05:45 UTC: [`fixtures/cases/landfalls.json`](../fixtures/cases/landfalls.json). It has every storm, the line quoted from each document, and the reason why 4 more were left out (Joaquin, Matthew, Irma, Fiona). A bulletin can come out up to half an hour before or after the landfall, so a part of a difference can be real change._

<!-- END generated:landfalls -->

[![Try it, asking the live oracle whether the pressure was above 920 mb: the first print, the bulletin's 920 mb, answers NO, and the final report's 932 mb answers YES](screenshots/storm.png)](https://bilgin-kocak.github.io/first-print/more.html#ask=NHC_LANDFALL_MB/2015220)

## Bets on the weather

New markets on cities' high temperatures open every day. The number they pay on isn't final when it is first published.

<!-- BEGIN generated:weather -->

| Where | Markets on the weather | Volume shown |
|---|---|---|
| Kalshi | 710 series, all time | 1.5 billion contracts |
| Polymarket, which pays out on chain | 1,935 settled events on a day's temperature, 2026-12-01 to 2026-12-25 | $34.7 million |

**1,889 of the 1,935 events on Polymarket have the same sentence on later corrections:**

> “Changes to observations within this market's timeframe will be considered until the first datapoint for the following date has been published, after which any alterations will not be considered.”

The US National Weather Service gives a day's high twice, in the evening and in the full report of the next morning. After that the climate record can still correct it. In 20 US cities that Kalshi has markets on, from 2025-01-01 to 2026-12-25:

| Compared | Days | Different |
|---|---|---|
| The last report of the evening and the first of the next morning | 14,254 | **975**, 6.8% |
| That report of the morning and the record now | 14,397 | **26**, 0.2% |

Kalshi had markets on 21 of those 26 corrected days. On 9 of them it had paid another range than the one the record is in now, as its rules say:

| Day | Evening | Morning | Record now | Kalshi paid | The record is in | Contracts |
|---|---|---|---|---|---|---|
| Miami, Aug 29, 2026 | 85°F | 90°F | **85°F** | [90° to 91°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHMIA-26AUG29&limit=100) | 87° or below | 109,057 |
| Houston, Jul 6, 2026 | 98°F | 98°F | **96°F** | [97° to 98°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHTHOU-26JUL06&limit=100) | 95° to 96° | 48,422 |
| Houston, Jul 5, 2026 | 98°F | 98°F | **96°F** | [97° to 98°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHTHOU-26JUL05&limit=100) | 95° to 96° | 63,146 |
| Houston, Jul 4, 2026 | 98°F | 99°F | **95°F** | [99° to 100°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHTHOU-26JUL04&limit=100) | 95° to 96° | 70,262 |
| Houston, Jul 3, 2026 | 98°F | 98°F | **95°F** | [97° to 98°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHTHOU-26JUL03&limit=100) | 95° to 96° | 74,496 |
| Houston, Jul 2, 2026 | 96°F | 96°F | **92°F** | [95° to 96°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHTHOU-26JUL02&limit=100) | 91° to 92° | 121,290 |
| New York, Feb 22, 2025 | 39°F | 39°F | **40°F** | [38° to 39°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHNY-25FEB22&limit=100) | 40° to 41° | 124,368 |
| Houston, Jan 26, 2025 | 77°F | 77°F | **70°F** | [71° or above](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHHOU-25JAN26&limit=100) | 69° to 70° | 79,482 |
| Miami, Jan 20, 2025 | 71°F | 71°F | **73°F** | [71° to 72°](https://api.elections.kalshi.com/trade-api/v2/historical/markets?event_ticker=KXHIGHMIA-25JAN20&limit=100) | 73° or above | 43,839 |

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-27 13:55 UTC: [`fixtures/markets/weather.json`](../fixtures/markets/weather.json). The reports come from [Iowa State University's archive](https://mesonet.agron.iastate.edu/wx/afos/) and the record from the [regional climate centers](https://www.rcc-acis.org/). The file has the counts of each city and every corrected day._

<!-- END generated:weather -->

- **The first full report is almost always right.** When it isn't, everyone who bet has been paid on a high that the record no longer has. Houston's was corrected on five days in a row in July 2026.
- **Evening or morning is a real choice.** A market that pays the same evening is faster, but its number changes more often. On First Print the first is `FirstPrint` and the second `Label(MORNING)`. [Two markets on New York's next high](https://bilgin-kocak.github.io/first-print/more.html#bets) ask both, every day.
- **The weather service posts no hash of its reports.** Our keys attest what they say, so the series is attested-only.

## A revision often changes an answer that was already paid

Kalshi runs markets on US jobs and growth. Its rules say to pay on the first figure, and it does. We compared every question it has settled with the next two official estimates of the same number:

[![Two charts, jobs and GDP growth: a ring at the figure Kalshi paid on and dots at the next two estimates. In 30 of 44 jobs reports and 11 of 22 quarters an answer changed](screenshots/often.png)](https://bilgin-kocak.github.io/first-print/more.html#reports)

<!-- BEGIN generated:answers -->

| Kalshi's settled questions on | Where a later estimate changed an answer | Answers that changed | Contracts traded on those |
|---|---|---|---|
| Jobs added in a month, Mar 2023 to Oct 2026 | **30 of 44** reports | 56 of 409 | 3.6 of 19.8 million |
| Real GDP growth in a quarter, Q2 2021 to Q3 2026 | **11 of 22** quarters | 18 of 192 | 2.3 of 14.9 million |

The closer the first figure was to a question's line, the more often a later one changed the answer:

| Jobs: first figure | Answers that changed | GDP growth: first figure | Answers that changed |
|---|---|---|---|
| Within 25,000 of the line | **50%**, 27 of 54 | Within 0.2 points of the line | **63%**, 10 of 16 |
| 25,000 to 50,000 away | **33%**, 18 of 54 | 0.2 to 0.5 points away | **22%**, 5 of 23 |
| 50,000 to 100,000 away | **9%**, 9 of 95 | 0.5 to 1 point away | **9%**, 3 of 32 |
| Further away | **1%**, 2 of 206 | Further away | **0%**, 0 of 121 |

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-24 22:40 UTC: [`fixtures/markets/revised-answers.json`](../fixtures/markets/revised-answers.json). The file holds every question with what Kalshi paid, and the figures from ALFRED, the St. Louis Fed's archive of past versions. A report counts once a later estimate has followed it._

<!-- END generated:answers -->

June 2025 is the clearest case. Kalshi paid YES on “above 0” and “above 100,000” at 147,000 jobs. The next two estimates were 14,000 and −13,000. Kalshi did what its rules say. The point is that the choice of version decides who gets paid, so it belongs in the contract.

## Market terms already say that later revisions don't count

It isn't only economic data. A score, a settlement price or a weather reading can also be corrected after a market has paid, so its terms have to say which version counts. Kalshi's and Polymarket's do, one sentence at a time:

<!-- BEGIN generated:terms -->

Kalshi's API lists 18,356 series, with 271.7 billion contracts traded. We read the terms behind most of that trading, 200 documents. At 2 of their addresses there is nothing to read. **The other 198 all leave out later revisions, and 98.8% of everything traded on Kalshi is under them.** Of these, 194 use the same sentence:

> “Revisions to the Underlying made after Expiration will not be accounted for in determining the Expiration Value.”

| Kalshi's category | Contracts traded | Of those, under terms that leave out later revisions |
|---|---|---|
| Sports | 176.9 billion | 99.4% |
| Crypto | 75.0 billion | 99.9% |
| Commodities | 5.5 billion | 99.6% |
| Elections | 5.0 billion | 93.3% |
| Financials | 1.6 billion | 84.2% |
| Politics | 1.5 billion | 62.9% |
| Economics | 1.5 billion | 85.5% |
| Entertainment | 1.5 billion | 69.7% |
| Climate and Weather | 1.5 billion | 94.1% |
| Mentions | 1.3 billion | 93.9% |

The rest of each category is under terms we didn't read. The other 9 categories are smaller. On First Print this sentence is `AsOf(t)`, with `t` at the contract's end.

Polymarket's rules choose more than one version. Of its 600 most traded events that ended in the past year, 140 have a sentence on later corrections, with $3.8 billion traded:

| What counts | Events | Traded | The sentence in the most traded one | On First Print |
|---|---|---|---|---|
| What stands when the market is settled | 128 | $3.5 billion | [Spain vs. Argentina - More Markets](https://polymarket.com/event/fifwc-esp-arg-2026-07-19-more-markets): “Revisions to officially declared final scores made after market resolution will not be accounted for in determining the outcome.” | `AsOf(t)`, with `t` at the settlement |
| What stands when the market's time is up | 9 | $220.4 million | [Strait of Hormuz traffic returns to normal by end of June?](https://polymarket.com/event/strait-of-hormuz-traffic-returns-to-normal-by-end-of-june): “Revisions to previously published data points made within this market’s timeframe will be considered.” | `AsOf(t)`, with `t` at the end of that time |
| What is published first | 3 | $134.4 million | [Will Crude Oil (CL) hit__ by end of March?](https://polymarket.com/event/will-crude-oil-cl-hit-by-end-of-march): “This market will resolve based on the settlement price as it appears on the CME settlement page at the time it is first published for that trading day, regardless of any later corrections or updates.” | `FirstPrint` |

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-25 10:51 UTC: [`fixtures/markets/revision-rules.json`](../fixtures/markets/revision-rules.json). The file names every document with the contracts traded under it. These are the terms published that day, and an older series may have been traded under earlier ones._

<!-- END generated:terms -->

- **Where people settle the contract, the sentence is enough.** Someone at the venue reads it and settles.
- **A contract that settles by itself has to be told.** A feed of the latest value can't tell it what stood at the contract's end. On First Print each of these sentences is a parameter of the contract, and the oracle keeps every version that the answer depends on.

## In 2000 one correction had two answers

The US pays both its inflation-indexed bonds and its pensions by its consumer price index. In September 2000 it found an error in that index. The bonds' rules already said which figure counts, so nobody had to decide anything. For the pensions it took a law, and more than nine months until the payments were announced:

<!-- BEGIN generated:correction -->

| Paid by the index | After the correction | Settled | On First Print |
|---|---|---|---|
| Inflation-indexed bonds and savings bonds | **The first figures stayed.** Payments “are not adjusted if previously reported CPI figures are revised” | On [2000-09-28](https://treasurydirect.gov/news/2000/release-09-28), the day the corrected index came out | `FirstPrint` |
| Social Security | **The difference was paid.** The increase for 2000 had been 2.4% and was [corrected to 2.5%](https://www.everycrsreport.com/files/2025-01-15_94-803_815e11bcbf9cbed6dd566260223f0cac6ff8120c.html) | By [an act of Congress](https://www.govinfo.gov/content/pkg/PLAW-106publ554/html/PLAW-106publ554.htm), signed on 2000-12-21. One-time payments to about 50 million people were [announced](https://www.ssa.gov/news/en/press/releases/2001-07-12.html) on 2001-07-12 | The difference between two versions, like [the swap](EXAMPLES.md#a-swap-on-the-revision) |

- **The error.** It was “in the software used to calculate” the index's rent components, “for the period January 1999 through August 2000” ([White House budget office, 2001-01-16](https://trumpwhitehouse.archives.gov/sites/whitehouse.gov/files/omb/bulletins/2001-2008/b01-04.pdf)).
- **How small it was.** The increase rests on the index's average in the third quarter of 1999. One of the three months was off by a tenth of a point: 164.7 in September instead of 164.8 (the same bulletin).
- **What the law asked for.** Payments that “are targeted to the amount of the shortfall experienced by individual beneficiaries”.

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-25 11:53 UTC: [`fixtures/cases/us-cpi-error-2000.json`](../fixtures/cases/us-cpi-error-2000.json). Of the release on the payments it has only the headline, because ssa.gov refuses scripts._

<!-- END generated:correction -->

- **Both answers are fair, but they aren't the same.** A contract that settles by itself has to be told in advance which one it is.
- **On First Print the bonds' rule is one parameter.** What Social Security did in the end, paying the difference between two versions, a contract can do by itself: [the swap](EXAMPLES.md#a-swap-on-the-revision) does it for growth.

## In 2025 a market settled before its number existed

Kalshi asked whether growth in Q3 2025 would be more than 4.0%. Its rule named the advance estimate of the US Bureau of Economic Analysis (BEA), due on October 30. Then the government shut down, and BEA [cancelled that estimate](https://www.bea.gov/news/blog/2025-12-10/economic-release-schedule-updates). The market settled anyway, at 3.8%. That was the same figure BEA had last published, for the quarter *before*. A month later BEA's first figure for Q3 2025 came out and gave the opposite answer:

[![Dated line: 3.8% for Q2 on Sep 25, no figure for Q3 on Oct 30, a market settled NO on 3.8% on Nov 24, and the first figure for Q3, 4.3%, on Dec 23, 2025](screenshots/cancelled.png)](https://bilgin-kocak.github.io/first-print/more.html#evidence)

<!-- BEGIN generated:cancelled -->

| “More than 4.0%” in Q3 2025? | When | Figure | Answer |
|---|---|---|---|
| [Chainlink's US GDP feed](https://etherscan.io/address/0x1e9cb00c0AC8d2a171f44E63bE7532AD7224F6D1), round 5 | updated 2025-10-30 12:34 UTC | 3.8% | NO |
| Kalshi [`KXGDP-25OCT30-T4.0`](https://api.elections.kalshi.com/trade-api/v2/historical/markets/KXGDP-25OCT30-T4.0) | settled 2025-11-24 20:42 UTC | 3.8% | **NO** |
| BEA's first figure for the quarter ([`fab6243979…`](https://stellar.expert/explorer/public/tx/fab624397944aae476db256b60cd39ea46b244e60d43d70907f5b3a59b47d4a2): its hash, on Stellar) | released 2025-12-23 13:30 UTC | **4.3%** | **YES** |
| The same question on First Print, `Label(ADV)` | settled in [`90eaeb07e9…`](https://stellar.expert/explorer/testnet/tx/90eaeb07e91625c3a81fee3aeb1df44e27c0d75d59fc3424d48df5c9c031c8e1) | none: `Unavailable` | **VOID**, every stake refunded |
| The same question on First Print, `FirstPrint` | settled in [`4d85c106f2…`](https://stellar.expert/explorer/testnet/tx/4d85c106f25b9cd0d0106619f281681dcd6401564f08d13efd649868e6894d08) | INITIAL 4.3% | **YES** |

Kalshi settled all 9 of its markets on that release at 3.8%, 2,240,243 contracts in total. [Polymarket's market](https://polymarket.com/event/us-gdp-growth-in-q3-2025) on the same quarter, with $764,541 traded, had named the same estimate. It waited, and closed on 2025-12-23 16:40 UTC, after BEA's first figure.

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-24 21:30 UTC: [`fixtures/markets/gdp-q3-2025.json`](../fixtures/markets/gdp-q3-2025.json), [`fixtures/feeds/chainlink-us-gdp.json`](../fixtures/feeds/chainlink-us-gdp.json)._

<!-- END generated:cancelled -->

- **One estimate, two readings.** Both venues had named the estimate BEA cancelled. One settled in November at 3.8%. The other waited until BEA published a figure in December.
- **On First Print the rule runs as code.** `Label(ADV)`, the rule Kalshi wrote, refunds everyone once the estimate is cancelled. `FirstPrint` waits for whatever BEA publishes first, and pays YES.
- `pnpm demo` replays both markets on testnet with BEA's real document and Commerce's real posting.

## In 2023 a revision threw off a live contract

Ampleforth's token on Ethereum follows a dollar target. Once a day its contract divided BEA's PCE price index by the index of July 2019, a constant in the contract. In September 2023 BEA revised the index back through its history and moved its base year from 2012 to 2017. The contract went on dividing by the old constant:

[![Three stretches of daily runs in 2023: a target of 1.165 dollars until Oct 2, 1.104 dollars instead of 1.166 for 11 runs from Oct 3, and 1.166 dollars from Oct 14](screenshots/revision.png)](https://bilgin-kocak.github.io/first-print/more.html#revision)

<!-- BEGIN generated:revision -->

| Daily runs | BEA's index ÷ July 2019 | Dollar target | Scale |
|---|---|---|---|
| until [2023-10-02](https://etherscan.io/tx/0x5d3bf976684cd95e661e6e5e9ae8fb9eb4ab8eb169da854d4d26b656a3ede918) | 127.178 ÷ 109.195 | $1.165 | both 2012 |
| **11 runs** from [2023-10-03](https://etherscan.io/tx/0x0173929b50f1e5e56158b4310d8a57b776c444aff5a55b341c3166f11b30ca04) | 120.551 ÷ 109.195 | **$1.104** | **2017 over 2012** |
| from [2023-10-14](https://etherscan.io/tx/0x6ccb4b00e8af09b50d3cdd676753bc148cfc4559c845ca38974d6fa391db20bd) | 120.551 ÷ 103.422 | $1.166 | both 2017 |

In 6 of the 11 runs the price was already within 2% of the right target, and the contract still added 898,851 AMPL to holders' balances. It took a token vote, [proposal 23](https://etherscan.io/tx/0x2bbd2a0f0e1b5263d8e10d7977d7577275edfd7ba9cfef35369cfea36ffc1920), and [a new version of the contract](https://etherscan.io/tx/0x3bfa4d91d2186dc55d5a0f038ab41e361fe9ac5f34ac134e35cf3091afcbb915).

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-24 21:36 UTC: [`fixtures/feeds/ampleforth-bea-revision.json`](../fixtures/feeds/ampleforth-bea-revision.json). The runs are event logs of [its contract](https://etherscan.io/address/0x1B228a749077b8e307C5856cE62Ef35d96Dca2ea), read from https://cloudflare-eth.com. BEA on the base year: [“The reference year for chain-type quantity and price indexes and for the chain-dollar estimates is updated to 2017 from 2012.”](https://www.bea.gov/sites/default/files/2023-09/gdp2q23_3rd.pdf)_

<!-- END generated:revision -->

- **What they planned next.** The proposal's last point was to look for “alternative data sources which do not revise past data”.
- **What First Print does instead.** It keeps every version. A contract asks for both months `AsOf` the same day and gets two figures on one scale. The oracle's test `two_months_as_of_one_day_are_on_one_scale` does it with BEA's figures: the ratio is 1.162 on one scale and 1.094 across two. The live oracle carries this index's quarterly change, not its level.

## It has already been to court

Argentina's GDP-linked bonds paid for a year only if growth beat a target written in 1993 prices. In March 2014 the statistics agency moved to 2004 prices, and it never published full-year 2013 in the old ones. One clause said how to adjust the target. The two sides read it differently, and it took a London court to decide what was owed:

<!-- BEGIN generated:court -->

| Reading of the clause | 2013 growth had to beat | Official 2013 growth | Owed for 2013 |
|---|---|---|---|
| Argentina: adjust the target once | [3.22%](https://caselaw.nationalarchives.gov.uk/ewca/civ/2024/641#para_43) | [2.93%](https://caselaw.nationalarchives.gov.uk/ewhc/comm/2023/711#para_98) | nothing |
| The courts: adjust it for every year | [1.26%](https://caselaw.nationalarchives.gov.uk/ewhc/comm/2023/711#para_252) | [2.93%](https://caselaw.nationalarchives.gov.uk/ewhc/comm/2023/711#para_98) | about [€1.33 billion](https://caselaw.nationalarchives.gov.uk/ewhc/comm/2023/711#para_256), plus interest |

Palladian Partners v Argentina, [[2023] EWHC 711 (Comm)](https://caselaw.nationalarchives.gov.uk/ewhc/comm/2023/711), upheld on appeal in [[2024] EWCA Civ 641](https://caselaw.nationalarchives.gov.uk/ewca/civ/2024/641). The official 2.93% was itself revised to [2.3%](https://caselaw.nationalarchives.gov.uk/ewca/civ/2024/641#para_43) in 2016. Each figure links to its paragraph, and [`fixtures/cases/argentina-gdp-2013.json`](../fixtures/cases/argentina-gdp-2013.json) quotes the sentences, read on 2026-12-24 14:27 UTC.

<!-- END generated:court -->

- This was a change of base year, not a revised estimate, but the question is the same: what does a contract do when the official figures change after it is signed?
- On First Print a contract names its figure before any money moves: the series, the period and the version. Later figures can't replace that version, and if it never comes out, the market refunds everyone after its deadline.

## The rule is usually a sentence

Contracts that follow an official statistic already say which figure counts. They say it in prose:

<!-- BEGIN generated:rules -->

| Who follows it | The rule, in their words | On First Print |
|---|---|---|
| Contracts that follow the US producer price index: agreements “with a lifetime worth in the trillions of dollars”, by the [estimate](https://www.bls.gov/ppi/publications/price-adjustment-guide-for-contracting-parties.htm) of the agency that publishes it, the Bureau of Labor Statistics (BLS) | BLS tells their writers to use “the latest version of the PPI data published as of the date specified”. “If contracting parties do not specify an exact date for making price adjustments, the contract should at least specify whether first-published, interim, or final data should be used for calculations.” | `AsOf(t)` with a date. Without one, `FirstPrint` or a later `Label` |
| US Treasury, on $2.19 trillion of inflation-protected bonds ([31 CFR 356](https://www.govinfo.gov/content/pkg/CFR-2025-title31-vol2/xml/CFR-2025-title31-vol2-part356-appB.xml)). A fund that tracks them is already a token on Stellar mainnet: [WisdomTree TIPS Digital Fund](https://stellar.expert/explorer/public/asset/TIPS-GAJ4KSYLVBJKQ4UBPKJJXPYWVIRZWVTIYRMHBXTHGCDS4XJXXYEUALVD), with 285 approved accounts ([its issuer's file](https://stellar.wisdomtree.com/.well-known/stellar.toml)) | “If a previously reported CPI is revised, we will continue to use the previously reported (unrevised) CPI in calculating the principal value and interest payments.” | `FirstPrint` |
| The same bonds, when a figure is missing | “If the CPI for a particular month is not reported by the last day of the following month, we will announce an index number based on the last available twelve-month change in the CPI.” “We will not replace it with the actual CPI when it is reported, except for use in the above formulas.” | A fallback fixed at issue, like `fallback_at` in [the note](EXAMPLES.md#a-gdp-linked-note) |
| Inflation swaps: 67 of the 73 index names in [FpML's list](https://www.fpml.org/coding-scheme/inflation-index-description) say which figure they follow | “EUR - Excluding Tobacco-Non-revised Consumer Price Index” is one index, “EUR - Excluding Tobacco-Revised Consumer Price Index” is another | `FirstPrint` for one, a later estimate for the other |
| Kalshi, on 206 US GDP markets with 14,603,540 contracts, such as [`KXGDP-26OCT30-T4.0`](https://api.elections.kalshi.com/trade-api/v2/historical/markets/KXGDP-26OCT30-T4.0) | “If real GDP (as measured by the BEA’s seasonally adjusted and annualized Advance Estimate) increases by more than 4.0, then the market resolves to Yes.” | `Label(ADV)` |
| Kalshi, on 441 US jobs markets with 20,237,676 contracts, such as [`KXPAYROLLS-25JUN-T0`](https://api.elections.kalshi.com/trade-api/v2/historical/markets/KXPAYROLLS-25JUN-T0) | “If the increase in total non-farm payroll employment is above 0 as reported by the Bureau of Labor Statistics Monthly Employment Situation Report for the month of June 2025, then the market resolves to Yes.” | `FirstPrint` |
| Polymarket, on 18 events on US growth with $8,590,376 traded, such as [Q3 2026](https://polymarket.com/event/us-gdp-growth-in-q3-2026-20260730144539767). They pay out on chain, and every rule leaves out later revisions | “If the advance estimate is not released, this market will resolve based on the first officially published figure for real GDP for the specified quarter (e.g., the ‘second’ or ‘third’ estimate, etc.), as reported by the BEA.” | `FirstPrint` |

BLS never published a consumer price index for October 2025. ISDA [wrote](https://www.isda.org/a/RARgE/CPI-U_Fixing_Market_Practice_Notice_25-11-2025.pdf) about the swaps that needed one: “ISDA members have expressed uncertainty as to what methodology to apply to determine an alternative to the October Level for the purposes of calculating the Initial Reference Index for New Trades, given that the October Level will not be published by BLS.”

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-24 19:03 UTC: [`fixtures/rules/us-tips.json`](../fixtures/rules/us-tips.json), [`fixtures/rules/inflation-swaps.json`](../fixtures/rules/inflation-swaps.json), [`fixtures/markets/kalshi-totals.json`](../fixtures/markets/kalshi-totals.json), [`fixtures/markets/polymarket-totals.json`](../fixtures/markets/polymarket-totals.json), [`fixtures/markets/gdp-q3-2026.json`](../fixtures/markets/gdp-q3-2026.json), [`fixtures/markets/jobs-june-2025.json`](../fixtures/markets/jobs-june-2025.json). BLS's sentences are in [`fixtures/rules/bls-price-adjustment.json`](../fixtures/rules/bls-price-adjustment.json), read on 2026-12-24 in a web reader, because bls.gov refuses scripts. None of them use First Print._

<!-- END generated:rules -->

First Print turns that sentence into a contract parameter, and the oracle enforces it.

## A feed gives the latest number, not the estimate

<!-- BEGIN generated:feed -->

[Chainlink's US GDP feed](https://etherscan.io/address/0x1e9cb00c0AC8d2a171f44E63bE7532AD7224F6D1) on Ethereum has changed its answer **14 times** since 2025-08-23. 5 times BEA had published a new quarter. **9 times it had revised a quarter the feed had already answered**, as in November:

| Round | Answer | Updated | “More than 4.0%?” | What it was (not in the feed) |
|---|---|---|---|---|
| 19 | 3.4% | 2026-10-29 12:33 UTC | **NO** | Q3 2026, advance estimate |
| 20 | 4.3% | 2026-11-25 13:32 UTC | **YES** | Q3 2026, second estimate |

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-24 21:36 UTC: [`fixtures/feeds/chainlink-us-gdp.json`](../fixtures/feeds/chainlink-us-gdp.json). Every round was read at Ethereum block 26702956 and matched to BEA's documents by figure and time._

<!-- END generated:feed -->

- A contract that reads the latest answer settles on whichever estimate is newest that day.
- Older rounds stay readable, but a round is a number and a time. It doesn't say which quarter or which estimate it holds.
- The time doesn't settle it either. Round 5 came four minutes after the cancelled estimate was due, and sent the quarter before's 3.8% again. A contract that takes the first update after a release would have settled on it.

## Who builds markets on Stellar, and what Chainlink's feeds give them

<!-- BEGIN generated:builders -->

GitHub has 87 public repositories that say they are a prediction market on Stellar or a part of one. They belong to **62 accounts**, if accounts with the same project count as one. **24 of these** have changed theirs since the start of December 2026. We searched for [“stellar prediction market”](https://github.com/search?q=stellar+prediction+market&type=repositories) and [“soroban prediction market”](https://github.com/search?q=soroban+prediction+market&type=repositories) and left out forks and what turned out to be something else. We didn't check which of them run. [The list](../fixtures/markets/stellar-demand.json) is in the repo.

Counted the same way, **43 accounts** have a repository for crop or weather insurance or for disaster aid on Stellar, 53 repositories in all, and 9 of the accounts have changed theirs since the start of December 2026 (searches: [“stellar insurance”](https://github.com/search?q=stellar+insurance&type=repositories), [“soroban insurance”](https://github.com/search?q=soroban+insurance&type=repositories), [“stellar disaster”](https://github.com/search?q=stellar+disaster&type=repositories), [“soroban disaster”](https://github.com/search?q=soroban+disaster&type=repositories), [“stellar humanitarian”](https://github.com/search?q=stellar+humanitarian&type=repositories), [“soroban humanitarian”](https://github.com/search?q=soroban+humanitarian&type=repositories)). Whoever pays by rain, wind or the strength of a storm has to say which report counts.

Chainlink's feeds are live on Stellar too. The Stellar Development Foundation [wrote](https://stellar.org/blog/foundation-news/chainlink-is-now-live-on-stellar-unleashing-a-new-wave-of-defi-innovation) on 2026-10-14 that with them “developers have access to the market data needed to launch secure lending markets, prediction markets, perpetual futures, and other innovative onchain financial applications”. [Its guide](https://stellar.org/blog/developers/ways-to-read-chainlink-prices-on-stellar-data-feeds-and-data-streams) says what the feeds cover: “nine assets at the time of writing, all priced against USD”.

| What Chainlink prices on Stellar | Feeds |
|---|---|
| Crypto | XLM / USD, BTC / USD, ETH / USD, LINK / USD |
| Stablecoin | USDC / USD, USDT / USD, EURC / USD |
| Commodity (gold) | XAUM reference rate |
| RWA | FLHY / USD |

_Generated by `pnpm readme` from what `pnpm fetch:evidence` read on 2026-12-31 06:21 UTC: [`fixtures/markets/stellar-demand.json`](../fixtures/markets/stellar-demand.json). As far as we know, none of these projects uses First Print._

<!-- END generated:builders -->

- A market on growth, inflation, jobs or a storm can't settle on one of these prices.
- First Print's feed answers [SEP-40](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0040.md), Stellar's draft standard for price feeds, with an official figure by version. [Stellar Hedge](EXAMPLES.md#a-market-built-for-token-prices), a market that another author wrote for token prices, settled on it without a change to its code.
