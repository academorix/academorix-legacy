# Build box stack: `AcademorixBuildBox` (ACA-2388)

`build-box.yaml` is the CloudFormation template of build box 1 (eu-west-1, Figentra account): VPC, one public
subnet, a security group with no inbound rule, the Session-Manager-only instance role, the instance, the retained
`/work` data disk and its snapshot policy. Until ACA-2388 it lived outside the repo as a hand-written mirror of a CDK
stack that was never deployed; this file is now the source for the live stack.

| File | What it is |
| --- | --- |
| `build-box.yaml` | the template |
| `change-set.sh` | prepares a change set from the template and fails unless nothing is replaced; never executes it |
| `test_build_box_template.py` | offline checks of the template and the script: Python standard library only, the script runs against a fake `aws` on `PATH` (no AWS call) |

```bash
python3 -m unittest discover -s infra/build-box/cloudformation -p 'test_*.py' -v
```

## Drift it fixes (state of the box on 28 Nov 2026)

| What | Was in the stack | On the box | Template now |
| --- | --- | --- | --- |
| AMI | SSM parameter, resolves again on every update (a newer image replaces the instance) | `ami-0b27c8d40b81d75ef` | `UbuntuAmi` pinned to `ami-0b27c8d40b81d75ef` |
| `/work` data disk | `DataGb` 440 | 2,048 GB (grown 25 Nov, `modify-volume` + `resize2fs`) | `DataGb` 2048 |
| Root disk | `RootGb` 60 | 1,024 GB (grown 24 Nov) | `RootGb` 1024, recorded (see below) |
| Cloudflare Tunnel egress | not in the stack | 4 rules on port 7844 (tcp + udp, `198.41.192.0/24`, `198.41.200.0/24`), added by hand | the same 4 rules |

**Why `RootGb` does not feed the instance.** CloudFormation cannot grow a root disk in place: any change to an
`AWS::EC2::Instance` `BlockDeviceMappings` entry other than `DeleteOnTermination` replaces the instance. So the
launch mapping reads `RootGbAtLaunch` (60, the launch size, never changed for this instance) and `RootGb` records the
real size (1024) as a parameter and an output. Grow the root disk with `ec2 modify-volume` + `growpart` +
`resize2fs`, then update `RootGb`.

## Preparing the change set

Needs an AWS session for the Figentra account that can read the stack and EC2 instances and create change sets (the
box's instance role cannot). The script:

1. reads the pinned AMI from the template and stops if the instance runs a different image;
2. reads the stack's deployed root size (`RootGb` before this change, `RootGbAtLaunch` after) and passes it as
   `RootGbAtLaunch`, so the launch mapping is unchanged;
3. reads the stack's parameter keys once and builds the parameters from the template's `Parameters`:
   - `UbuntuAmi` = the pinned id, `DataGb` 2048, `RootGb` 1024 and `RootGbAtLaunch` (step 2) are set by the script;
   - every other parameter the stack has is kept (`UsePreviousValue`);
   - a parameter the stack does not have (newer than the deployed template) is left out, so CloudFormation takes the
     template `Default`; the script prints `new parameter <key>: template default <value>` and what that default
     does. CloudFormation refuses `UsePreviousValue` for such a key ("Cannot specify usePreviousValue as true for a
     parameter key not in the previous template"), which is how the first run failed on `AllowTestbed`;
   - a new parameter without a `Default` stops the script (exit 2) before anything is created: give it a `Default`
     that keeps the box as it runs today;
   - a stack parameter the template no longer has is dropped (printed);
4. creates the change set, prints the changes and exits 1 if any `Modify` has `Replacement` other than `False`, or
   anything is removed.

```bash
infra/build-box/cloudformation/change-set.sh      # STACK / AWS_REGION / CHANGE_SET_NAME optional
```

Parameters newer than the deployed stack, with the default the change set takes and what it does to the box:

| Parameter | Default | Effect on the box |
| --- | --- | --- |
| `AllowTestbed` | `false` | none: the testbed stays off. The role keeps the `NothingThatReachesOtherSystems` deny including `ec2:*` and gets no `TestbedClient` policy, as the role description says the box runs today. `true` would add the testbed policy and drop the `ec2:*` deny: only on the owner's yes, never through this change set. |
| `RootGbAtLaunch` | `60` | none: not defaulted, the script passes the deployed `RootGb` (60, the launch size) so the launch mapping is unchanged. |

The owner's run named only `AllowTestbed`; if the stack also lacks another parameter, the script prints it the same
way. `DataSnapshotId` (default empty) changes nothing for a `/work` disk created blank; if the disk came from a
snapshot, the change set lists `DataVolume` for replacement and the script stops. Any other new parameter is printed
as "not reviewed": read its `Description` in `build-box.yaml` and the changes before the go.

Expected output for the stack as deployed (no `AllowTestbed`, no `RootGbAtLaunch`):

```text
change-set: stack=AcademorixBuildBox region=eu-west-1 name=aca-2388-<UTC time>
change-set: instance=<instance id> ami=ami-0b27c8d40b81d75ef (pinned) launch root=60 GB
change-set: new parameter RootGbAtLaunch: set to 60, the deployed RootGb (the launch size)
change-set: new parameter AllowTestbed: template default false
change-set:   AllowTestbed=false: no change: the testbed stays off (no TestbedClient policy, ec2:* stays denied)
<changes table>
change-set: OK: no resource is replaced or removed. Not executed.
```

Expected changes, all `Modify` with `Replacement: False`:

| Resource | What changes |
| --- | --- |
| `Sg` | 4 egress rules added (the 7844 rules, see "Before executing") |
| `DataVolume` | size 440 to 2048 |
| `DailySnapshots` | `Description` (and `PolicyDetails`): the deployed template still has the 16 Nov policy; the live schedules (`every-4h` 12 kept, `daily` 7 kept, `snapshot-of` tags) already match since the 17 Nov repair, so in AWS only the description changes |

DLM accepts only letters, digits, spaces, `_` and `-` in a policy description and a schedule name (no brackets, no
commas); creating the change set does not check it, executing does. `test_dlm_text_uses_only_characters_dlm_accepts`
guards it. The parameter type change on `UbuntuAmi` resolves to the same image id, so `Instance` should not be listed; if it is,
the script stops. `InstanceRole` should not be listed either: if it is (`Modify`, `Replacement: False`), the live
inline policy differs from the `AllowTestbed` `false` branch; compare the two before the go.

## Before executing (a separate go on the stack, not done by agents)

Follow the go / no-go steps on the owner page on ACA-2388, in order: read the live policy, delete any older change
set (one made before the description fix carries the description DLM refuses), check the 6 h window, make a fresh
change set with this script, remove the 4 hand-added 7844 rules, execute, check, and its "Roll back" section if the
update fails. Why each step is there:

- **The 7844 rules already exist on the group.** CloudFormation adds the rules it did not have before, and EC2 can
  refuse an egress rule that already exists (`InvalidPermission.Duplicate`), which fails the update and rolls it back.
  Remove the 4 hand-added 7844 rules from the group just before executing (the preview tunnel drops for the length of
  the update), or execute and, on that error, do so and run the script again.
- **`DataVolume` already has 2,048 GB.** The update asks EC2 to modify the volume to the size it already has. If EC2
  refuses a no-op modification the update rolls back with nothing changed; report it on ACA-2388 before trying
  anything else.
- The volume's provisioned performance (12,000 IOPS, 500 MB/s) is not in the template; the update does not change
  it, but a new volume made from this template would get gp3 defaults.
- The 6 h EBS modification window applies: no other `modify-volume` on the data disk in the 6 h before.
