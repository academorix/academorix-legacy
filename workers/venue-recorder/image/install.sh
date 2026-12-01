#!/bin/sh
# The venue recorder's box image (ACA-2832): run once, as root, on a fresh Debian 12 (bookworm) minimal install on
# the mini PC (x86-64 with TPM 2.0; a Jetson only when on-site analysis is needed). The disk is then cloned for the
# next box. It installs Node 24 and ffmpeg, the recorder in /opt/academorix-recorder, its user, an encrypted buffer
# volume unlocked by the TPM (a stolen box's buffer can't be read elsewhere), the firewall (nothing inbound) and the
# two services. The installer writes /etc/academorix-recorder/config.json afterwards (see README.md).
#
#   sh install.sh <buffer-device>     e.g. sh install.sh /dev/nvme0n1p3  (the partition is ERASED)
set -eu

BUFFER_DEV="${1:?usage: install.sh <buffer-device>}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"

apt-get update
apt-get install -y --no-install-recommends ca-certificates curl gnupg ffmpeg cryptsetup tpm2-tools nftables
# Node 24 from NodeSource's signed repository.
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
apt-get update
apt-get install -y --no-install-recommends nodejs

# The recorder's user: no login, no home outside its state folder.
id academorix-recorder >/dev/null 2>&1 || useradd --system --home-dir /var/lib/academorix-recorder --shell /usr/sbin/nologin academorix-recorder
install -d -m 0700 -o academorix-recorder -g academorix-recorder /var/lib/academorix-recorder
install -d -m 0755 /opt/academorix-recorder
cp -R "$HERE/src" /opt/academorix-recorder/
install -d -m 0750 -o root -g academorix-recorder /etc/academorix-recorder

# The buffer volume: LUKS2, its key sealed to this box's TPM (PCR 7, Secure Boot state), mounted at boot.
cryptsetup luksFormat --type luks2 --batch-mode "$BUFFER_DEV"
systemd-cryptenroll --tpm2-device=auto --tpm2-pcrs=7 "$BUFFER_DEV"
echo "academorix-buffer UUID=$(blkid -s UUID -o value "$BUFFER_DEV") none tpm2-device=auto,discard" >> /etc/crypttab
systemctl daemon-reload
systemctl start systemd-cryptsetup@academorix\\x2dbuffer.service
mkfs.ext4 -q -L academorix-buffer /dev/mapper/academorix-buffer
install -d -m 0700 -o academorix-recorder -g academorix-recorder /var/lib/academorix-recorder/buffer
echo "/dev/mapper/academorix-buffer /var/lib/academorix-recorder/buffer ext4 defaults,noatime,nodev,nosuid,noexec 0 2" >> /etc/fstab
mount /var/lib/academorix-recorder/buffer
chown academorix-recorder:academorix-recorder /var/lib/academorix-recorder/buffer
chmod 0700 /var/lib/academorix-recorder/buffer

# Nothing inbound (outbound only, no port forwarding at the venue).
install -m 0644 "$HERE/image/nftables.conf" /etc/nftables.conf
systemctl enable --now nftables.service
# No remote login on the box: it is managed from Academorix and by the person in front of it.
systemctl disable --now ssh.service 2>/dev/null || true

install -m 0644 "$HERE/image/academorix-recorder.service" /etc/systemd/system/
install -m 0644 "$HERE/image/academorix-recorder-pair.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable academorix-recorder.service academorix-recorder-pair.service
echo "Installed. Write /etc/academorix-recorder/config.json (mode 0640, group academorix-recorder), then reboot: the Pair screen asks for the code."
