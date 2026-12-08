import { describe, expect, it } from "vitest";
import { DEFAULT_PER_PAGE, pageWindow, parseGroups, parsePage, parsePerPage } from "@/lib/pagination";

describe("paginação do extrato", () => {
  it("aceita só as opções de itens por página", () => {
    expect(parsePerPage("50")).toBe(50);
    expect(parsePerPage("7")).toBe(DEFAULT_PER_PAGE);
    expect(parsePerPage(undefined)).toBe(DEFAULT_PER_PAGE);
  });

  it("página inválida vira 1", () => {
    expect(parsePage("3")).toBe(3);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-2")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage(undefined)).toBe(1);
  });

  it("grupos: inválidos são ignorados e todos marcados equivale a Todas", () => {
    expect(parseGroups("income,trade,xyz")).toEqual(["trade", "income"]);
    expect(parseGroups("trade,income,cash,corporate")).toEqual([]);
    expect(parseGroups("")).toEqual([]);
  });

  it("janela de páginas com reticências", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(1, 4)).toEqual([1, 2, 3, 4]);
    expect(pageWindow(5, 10)).toEqual([1, null, 4, 5, 6, null, 10]);
    expect(pageWindow(1, 10)).toEqual([1, 2, null, 10]);
    expect(pageWindow(3, 10)).toEqual([1, 2, 3, 4, null, 10]);
  });
});
