import { calculateProgram } from "./intensity";
import { convertIntensity } from "./intensity-migration";
self.onmessage = ({ data }) => {
  try {
    self.postMessage({
      value: data.conversion
        ? convertIntensity(data.conversion)
        : calculateProgram(data.program),
    });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
