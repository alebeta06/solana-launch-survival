import { CheckForm } from "@/components/CheckForm";
import { Attribution } from "@/components/common";

export default function Check() {
  return (
    <>
      <div>
        <h1>Check a token</h1>
        <p>Paste a mint to see its launchpad, its age, its sustained hours and where it stands on its launchpad&apos;s survival curve.</p>
      </div>
      <CheckForm />
      <Attribution />
    </>
  );
}
