import { dataOf, loadFinding } from "@/lib/findings";
import { OverviewView } from "@/components/views";

export default function Overview() {
  return (
    <>
      <header className="hero">
        <h1>How many tokens from each Solana launchpad are still alive?</h1>
        <p className="subtitle">Survival with censoring: a token too young for a horizon counts neither as dead nor as alive there.</p>
      </header>
      <OverviewView km={dataOf(loadFinding("km"))} naive={dataOf(loadFinding("naive"))} signals={dataOf(loadFinding("signals"))} />
    </>
  );
}
