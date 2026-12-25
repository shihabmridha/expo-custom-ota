# Investigating update delivery

## Start with the rollout

Open **Overview** and find the channel, platform and runtime. Each combination has a separate deployment. An uploaded release may still be a draft. Publishing or promoting it changes which manifest the server offers on a matching check. A rollback to embedded asks compatible clients to return to the bundle in their binary.

Overview uses the last check per install over seven days. If nine installs checked in, eight matched an update deployment and six reported its ID, adoption is **6 of 8 (75%)**. Check the ninth install under **No deployment** or a rollback target. Missing current IDs on an update target count in the denominator. A dash means there is no applicable rate.

Use **Inspect** to carry the target into Devices. The URL keeps the channel, platform, runtime and activity window. Refresh after publishing or testing a launch.

## Find a specific install

Choose **Find an install**. Search by full install ID or exact application user ID. Include older retained records if the app has been quiet. Expand a row for the full IDs, source revision when available, first check and check count.

| Last check result | What to check |
| --- | --- |
| Manifest served | Compare the last manifest with the last reported ID. Check again after the app has applied the update. |
| On target | The reported ID matched the deployment at check time. A newer release may have gone live since. |
| No matching deployment | Verify the channel, platform and runtime in Simulator. Check the application default if the client omitted its channel. |
| Rollback sent or already embedded | Compare the current and embedded IDs on the next check. |
| Missing embedded ID | The server could not issue a rollback because the client omitted its embedded ID. |
| Signing unavailable | Check the application's signing configuration. |
| Directive unsupported | The server selected a rollback, but the client needs protocol version 1 and multipart support to receive it. |
| Result unknown | Older rows have no stored decision until the next tracked check. |

When no update is available, the last check records the reason even if the client receives HTTP 404 because it cannot accept a directive. The last manifest stays available. User ID and hardware fields are also last known. A user-only fallback can combine multiple devices and is excluded from active adoption. Reinstalling can create another install ID. Checks with no usable identity cannot appear in the install list.

## Check a release

Open **Releases**, select a release, then choose **View recipients** for a platform. Use **No launch report** to find retained sends without a matching confirmation. The same history appears in **Devices → Every update**.

- **Sent** records the server preparing a manifest response. The content-addressed asset requests do not identify a complete client download.
- **Launched** requires the same identity to report that update ID after a recorded send. The report may arrive well after launch. A missing report alone cannot diagnose a failed download, a crash or an uninstall.
- The last report can differ from the launch history. An install can launch several releases over its lifetime.
- Events are deduplicated by application, identity, update ID and kind. While an earlier confirmation is retained, another launch of the same update does not create a second confirmation. Check **Last report** for the latest observed ID.
- A promoted variant retains its ID. Its history covers all channels and includes user-only identities. Never sum those events across targets.
- Pruning can remove a send before its confirmation. If the server sends the update again, the old report appears as **Before this send** until the install reports that update again. That first new report replaces the old confirmation. **Matched launches** and **No launch report** split retained sends using the same rule as the launch rate. **All** and the chart also include historical reports without a matching send.
- Daily checks count requests across channels and runtimes, including repeats, in UTC.

## Deployment and data collection

Deploy the backend with migration `0005_last_check_result` before serving the new dashboard. The server runs migrations on startup. The nullable field is overwritten during the existing install upsert. There is no backfill, new client header or per-check event log. The same tracking switch and retention job apply. Disabling tracking stops new install observations. Previously retained history can still be available through the admin API.

The overview endpoint reads deployment targets and install state without scanning delivery events. Detailed history is loaded separately. Tracking remains best effort and does not participate in update selection.
