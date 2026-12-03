import { proxyFeed } from './_proxy.js';

export const onRequestGet = () => proxyFeed('https://feodotracker.abuse.ch/downloads/ipblocklist.json');
