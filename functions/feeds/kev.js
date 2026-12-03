import { proxyFeed } from './_proxy.js';

export const onRequestGet = () =>
  proxyFeed('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json');
