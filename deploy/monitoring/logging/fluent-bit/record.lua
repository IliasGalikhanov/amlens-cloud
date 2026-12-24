-- Makes one flat record out of a parsed container log line.
-- The pod name comes from the log file name, so Kubernetes API access is not
-- needed. "service" means the whole stream in Monium, so our field of that
-- name becomes "app" (the Deployment name).
function record(tag, timestamp, rec)
  local pod = string.match(tag, "containers%.([^_]+)_")
  if pod then
    rec["pod"] = pod
    rec["app"] = string.match(pod, "^(.+)%-[a-z0-9]+%-[a-z0-9]+$") or pod
  end
  rec["service"] = nil
  rec["_p"] = nil
  rec["time"] = nil

  -- Plain text (a Go panic, for example) has no fields of its own.
  if rec["msg"] == nil then
    rec["msg"] = rec["log"] or ""
    if rec["level"] == nil then
      rec["level"] = rec["stream"] == "stderr" and "ERROR" or "INFO"
    end
  end
  rec["log"] = nil
  rec["level"] = string.upper(tostring(rec["level"] or "INFO"))
  return 2, timestamp, rec
end
