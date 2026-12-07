# Sourced for the interactive NEXUS shell.
PS1='nexus:~# '

apk() {
  command apk --allow-untrusted "$@"
  status=$?
  if [ -d /nexus ] && [ -f /etc/apk/world ] && [ -f /etc/nexus-base-world ]; then
    mkdir -p /nexus/.nexus 2>/dev/null
    grep -vxF -f /etc/nexus-base-world /etc/apk/world > /nexus/.nexus/packages 2>/dev/null || true
  fi
  return $status
}
