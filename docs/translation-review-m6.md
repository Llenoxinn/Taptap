# M6 — Native-Speaker Translation Review Sheet

_Milestone reference: [PLAN.md](../PLAN.md) §4 (M6) & [DESIGN.md](../DESIGN.md) §4._

Before publishing the public APK on GitHub Releases, a native **Filipino** speaker and a native **Cebuano** speaker must review every string below for naturalness, clarity under stress, and accuracy (especially P4 status honesty and `"Not monitored"` warnings).

- **Filipino reviewer:** ________________________  Date: __________  Sign-off: `[ ]`
- **Cebuano reviewer:** ________________________  Date: __________  Sign-off: `[ ]`

## Core Safety, SOS, Status & Relay Strings

| Key | English (`values`) | Filipino (`values-b+fil`) | Cebuano (`values-b+ceb`) | OK? |
|---|---|---|---|---|
| `not_monitored` | Not monitored. Call 911 if you can. | Walang nagbabantay. Tumawag sa 911 kung kaya. | Walay nagbantay. Tawag sa 911 kon makaya. | [ ] |
| `onboarding_test_warning` | This is a test version. Nobody is watching for SOS messages. In an emergency, call 911 if you can. | Test version ito. Walang nagbabantay ng mga SOS. Sa emergency, tumawag sa 911 kung kaya. | Test version ni. Walay nagbantay sa mga SOS. Sa emergency, tawag sa 911 kon makaya. | [ ] |
| `home_test_banner` | Test version · not monitored · call 911 | Test version · walang nagbabantay · tumawag sa 911 | Test version · walay nagbantay · tawag sa 911 | [ ] |
| `priority_critical` | Critical — trapped or injured | Kritikal — naipit o sugatan | Kritikal — naipit o samdan | [ ] |
| `priority_urgent` | Urgent — need rescue, evacuation, or missing person | Agaran — kailangan ng rescue, paglikas, o nawawala | Dinalian — kinahanglan og rescue, pagbakwit, o nawala | [ ] |
| `priority_info` | Info — hazard, supplies, I'm safe | Impormasyon — panganib, suplay, ligtas ako | Impormasyon — kakuyaw, suplay, luwas ko | [ ] |
| `status_saved` | Saved on your phone | Naka-save sa phone mo | Na-save sa imong phone | [ ] |
| `status_delivered_title` | Reached responders | Nakarating sa mga rescuer | Naabot sa mga rescuer | [ ] |
| `status_ack` | Help is coming. | Naabot na. Parating na ang tulong. | Naabot na. Padulong na ang tabang. | [ ] |
| `status_guidance` | Keep Taptap open and your phone charged. Move to higher ground if safe. | Panatilihing bukas ang Taptap at naka-charge ang phone. Lumipat sa mas mataas na lugar kung ligtas. | Ipadayon nga abli ang Taptap ug puno ang baterya. Balhin sa mas taas nga lugar kon luwas. | [ ] |
| `relay_on` | Taptap is relaying | Nagpapasa ang Taptap | Nagpasa ang Taptap | [ ] |
| `relay_auto_on` | No signal — Taptap turned on relaying | Walang signal — binuksan ng Taptap ang pagpapasa | Walay signal — giablihan sa Taptap ang pagpasa | [ ] |
| `relay_auto_failed` | No signal — tap to turn on relaying | Walang signal — i-tap para buksan ang pagpapasa | Walay signal — i-tap aron ablihan ang pagpasa | [ ] |
| `relay_low_battery` | Low battery: passing Critical messages only. | Mababang baterya: mga Kritikal na mensahe lang ang ipinapasa. | Ubos nga baterya: mga Kritikal nga mensahe ra ang ipasa. | [ ] |
| `battery_guide_title` | Keep Taptap relaying | Panatilihing bukas ang pagpapasa | Ipadayon ang pagpasa sa Taptap | [ ] |
| `soak_log_title` | Local relay battery log (device only) | Lokal na log ng baterya (sa phone lang) | Lokal nga log sa baterya (sa phone ra) | [ ] |

## How to update translations

Edit `android/src/main/res/values-b+fil/strings.xml`, `android/src/main/res/values-tl/strings.xml` (mirror of Filipino for older Android locales), and `android/src/main/res/values-b+ceb/strings.xml`, then run `.\gradlew.bat :android:testDebugUnitTest --tests "*TranslationsTest*"`.
