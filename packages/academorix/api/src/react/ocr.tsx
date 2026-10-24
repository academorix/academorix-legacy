import { useQuery } from "@tanstack/react-query";

import { cacheOptions, endpointKey, type EndpointSpec } from "../endpoint-registry";
import { ocrReading } from "../ocr";
import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/*
 * Document scans (row 12.13): submit an upload, poll while it is read, review and confirm.
 * Identity scans carry personal data, so a scan is never kept once its sheet closes.
 */

const JOB: EndpointSpec = {
  resource: "ocr",
  op: "get",
  method: "GET",
  params: ["id"],
  sensitive: true,
};

/** One scan of mine; polls every 2 s while it is queued or being read. */
export const useOcrJob = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: endpointKey(JOB, { id: id ?? "" }),
    queryFn: () => api.ocrJob(id!),
    enabled: !!id,
    refetchInterval: (q) => (ocrReading(q.state.data) ? 2_000 : false),
    ...cacheOptions(JOB),
  });
};

export const useSubmitOcrJob = () => usePageWrite("submitOcrJob", ["ocr"]);
export const useEditOcrField = () => usePageWrite("editOcrField", ["ocr"]);
export const useConfirmOcrJob = () => usePageWrite("confirmOcrJob", ["ocr"]);
export const useDiscardOcrJob = () => usePageWrite("discardOcrJob", ["ocr"]);
export const useRetryOcrJob = () => usePageWrite("retryOcrJob", ["ocr"]);
