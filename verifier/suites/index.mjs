import smoke from "./01-smoke.mjs";
import baseline from "./02-baseline.mjs";
import annualSeed from "./03-annual-seed.mjs";
import effort from "./04-effort.mjs";
import taxon from "./05-taxon.mjs";
import breeding from "./06-breeding.mjs";
import annual from "./07-annual.mjs";
import csv from "./08-csv.mjs";
import ui from "./09-ui.mjs";
import persistence from "./10-persistence.mjs";
import performance from "./11-performance.mjs";
import migration from "./12-migration.mjs";

export const SUITES = [smoke, baseline, annualSeed, effort, taxon, breeding, annual, csv, ui, persistence, performance, migration];
