import { expect, it } from "vitest";
import { checkDocFiles, MAX_DOC_BYTES } from "@/lib/documents";

const file = (name: string, size: number) => { const f = new File(["x"], name); Object.defineProperty(f, "size", { value: size }); return f; };

it("accepts several PDF/PNG/JPEG files up to 2 MB and rejects larger or other files", () => {
  const { ok, rejected } = checkDocFiles([file("proof.png", 1000), file("slip.jpeg", MAX_DOC_BYTES), file("bill.pdf", 5), file("big.jpg", MAX_DOC_BYTES + 1), file("run.exe", 10)]);
  expect(ok.map((f) => f.name)).toEqual(["proof.png", "slip.jpeg", "bill.pdf"]);
  expect(rejected).toHaveLength(2);
});

it("scrolling over a focused number box leaves its value unchanged", async () => {
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  const { createElement } = await import("react");
  const { Input } = await import("@/components/ui/input");
  const { getByLabelText } = render(createElement(Input, { type: "number", "aria-label": "Rate", defaultValue: "2150" }));
  const box = getByLabelText("Rate") as HTMLInputElement;
  box.focus();
  fireEvent.wheel(box, { deltaY: 100 });
  expect(document.activeElement).not.toBe(box);
  expect(box.value).toBe("2150");
  cleanup();
});
