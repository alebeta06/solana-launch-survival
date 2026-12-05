import { CheckForm } from "@/components/CheckForm";
import { Attribution } from "@/components/common";

export default function Check() {
  return (
    <>
      <h1>Comprobar un token</h1>
      <p>Pega un mint y verás su launchpad, su edad, sus horas sostenidas y en qué punto de la curva de supervivencia de su launchpad está.</p>
      <CheckForm />
      <Attribution />
    </>
  );
}
