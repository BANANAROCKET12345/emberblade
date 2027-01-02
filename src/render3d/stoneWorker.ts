import { bakeStoneData } from './stoneBake';

self.onmessage = (e: MessageEvent<number>) => {
  const data = bakeStoneData(e.data);
  (self as unknown as Worker).postMessage(data, [data.albedo.buffer, data.normal.buffer, data.orm.buffer]);
};
