/** Iowa State University's archive of the US weather service's reports, one address for each. */
const RECORDED = "https://mesonet.agron.iastate.edu/api/1/nwstext/";
const ANSWERS = "https://iem.weather.im/api/1/nwstext/";

/** The address of a report as our records name it, by the report's name in the archive. */
export const iowaReport = (name: string) => `${RECORDED}${name}`;

/**
 * Where to ask for a report from the archive. Since Dec 31, 2026 the recorded address sends its
 * readers on to another one, and a web page can't follow: that answer lacks the header that allows
 * it. The records keep the address that they were made with.
 */
export const iowaAnswers = (url: string) => url.replace(RECORDED, ANSWERS);
