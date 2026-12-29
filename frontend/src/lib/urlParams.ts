import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

type UrlParamValue = string | number | boolean | null | undefined;

export function useUrlParams() {
  const [searchParams, setSearchParams] = useSearchParams();

  const updateUrlParams = useCallback(
    (
      updates: Record<string, UrlParamValue>,
      options: { replace?: boolean } = {}
    ) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === undefined || value === "") {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      }
      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace: options.replace ?? false });
      }
    },
    [searchParams, setSearchParams]
  );

  return { searchParams, updateUrlParams };
}

export function readUrlInt(
  searchParams: URLSearchParams,
  key: string,
  fallback: number,
  minimum = 1
): number {
  const value = Number(searchParams.get(key));
  return Number.isInteger(value) && value >= minimum ? value : fallback;
}
