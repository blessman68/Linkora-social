import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { BlurhashImage } from "../BlurhashImage";

it("keeps the replacement fallback when an earlier decode finishes after failure", async () => {
  const frame = (src: string) => <BlurhashImage src={src} alt={src} width={80} height={80} />;
  const { container, rerender } = render(frame("first.jpg"));
  const image = () => container.querySelector("img")!;
  Object.defineProperty(image(), "decode", { value: undefined });
  fireEvent.load(image());
  expect(image().style.opacity).toBe("1");

  rerender(frame("slow.jpg"));
  const slow = image();
  expect(slow.style.opacity).toBe("0");
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  slow.decode = jest.fn(() => pending);
  fireEvent.load(slow);
  expect(slow.decode).toHaveBeenCalled();

  rerender(frame("broken.jpg"));
  fireEvent.error(image());
  await act(async () => {
    finish();
    await pending;
  });
  expect(image()).not.toBe(slow);
  expect(image().alt).toBe("broken.jpg");
  expect(image().style.opacity).toBe("0");
  expect(image().previousElementSibling).toHaveStyle({ opacity: "1" });
});
