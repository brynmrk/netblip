# History and token-cache persistence

History appends and explicit clear use cooperative exclusive sidecar locks and same-directory temporary files. An existing lock rejects contention immediately; retry after the other writer finishes. On Windows, lock creation retries EPERM up to nine times at 5 ms intervals; a persistent EPERM is returned to the caller. No automatic stale-lock stealing: stop all writers (including watch processes), verify no process is using the file, then manually remove the corresponding `.netblip-lock` sidecar. Orphan `.netblip-*.tmp` files may be removed after all writers stop. Do not remove locks while any writer is active.

History mutation rejects input or serialized output above 16 MiB. Public loadHistory remains unrestricted. Corrupt or non-array history is preserved on append. Archive the original file while all writers are stopped, then select a new history path or explicitly clear the old file. No automatic eviction. Clear does not parse existing contents.

Token-cache reads and writes are bounded to 64 KiB and failures are best effort. Rejected-token deletion compares under the same mutation lock. Existing TTL and refresh behavior remain unchanged.

New files use POSIX mode 0600 and newly created directories 0700, subject to platform behavior; Windows inherits ACLs. Existing file mode is not preserved on replacement. Final symlinks and multiple hard links are rejected for mutations. Parent paths are resolved; case aliases and hostile concurrent directory changes are not guaranteed safe. Use one consistent path in a trusted local directory. Older clients and other noncooperating writers are outside the guarantee. Network filesystems are not supported by these guarantees.

File data is flushed before rename; directory metadata is not flushed. Atomic visibility on supported local filesystems is not a universal power-loss durability guarantee. A cleanup error after rename can report failure after the replacement committed. No truncate-in-place fallback.

Mutation reads reject invalid UTF-8 and history numbers that parse as non-finite values, preserving the original bytes. Public loadHistory retains its existing behavior. History mutation targets ending in `.netblip-lock` or matching `.netblip-<UUID>.tmp` are reserved (case-insensitive, including trailing dot/space aliases). Select a different history path; if recovering an existing file with a reserved name, stop all writers and copy it to a non-reserved path before attempting mutation. Public reads remain available.

## Windows concurrency validation

On Windows Server 2025 with Node 22.24.0, [diagnostic run 51383205184](https://github.com/brynmrk/netblip/actions/runs/51383205184) ran the unchanged 16-writer test 50 times each against original head `010de25ebb888fd0ce1f5982543f7ee3c19163f5` and diagnostic head `427d9c3a8640111462fe82e1cebfca191990a107`, whose persistence code was unchanged. The original passed 50/50; the diagnostic head failed 3/50 with EPERM on exclusive creation of the lock sidecar. The uploaded artifact contains per-iteration output and structured filesystem errors (subject to artifact retention). The failures are consistent with transient Windows filesystem contention, but the exact underlying OS cause was not established.

The retry remains bounded and does not steal locks or suppress persistent permission failures. Stress testing cannot prove the absence of rare filesystem races; failures after the retry budget continue to be reported. The CI artifact for the final PR head records the current runner, commit, results, and filesystem errors.
