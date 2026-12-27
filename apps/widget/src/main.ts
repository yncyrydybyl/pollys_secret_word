// Placeholder entry (step 1 builds the engine only). The widget is built on top of @polly/sim.
import { SIM_VERSION } from "@polly/sim";

const app = document.getElementById("app");
if (app) app.textContent = `Polly's Secret Word (sim ${SIM_VERSION})`;
