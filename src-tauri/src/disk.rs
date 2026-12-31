//! Physical storage identity is only used for scheduling, never authorization.

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Device {
    pub number: Option<u32>,
    pub fast: bool,
}

impl Device {
    pub const UNKNOWN: Self = Self {
        number: None,
        fast: false,
    };

    pub fn limit(self, cpu: usize, max_lanes: usize) -> usize {
        if self.number.is_some() && self.fast {
            cpu.min(max_lanes)
        } else {
            1
        }
    }
}

#[derive(Default)]
pub struct Devices {
    #[cfg(windows)]
    volumes: std::collections::HashMap<Vec<u16>, Device>,
}

impl Devices {
    pub fn resolve(&mut self, canonical: &std::path::Path) -> Device {
        #[cfg(windows)]
        {
            let Some(mount) = volume_mount(canonical) else {
                return Device::UNKNOWN;
            };
            *self
                .volumes
                .entry(mount)
                .or_insert_with_key(|mount| identify_volume(mount).unwrap_or(Device::UNKNOWN))
        }
        #[cfg(not(windows))]
        {
            let _ = canonical;
            // Filesystem device numbers can identify partitions, not physical media.
            Device::UNKNOWN
        }
    }
}

#[cfg(windows)]
fn volume_mount(path: &std::path::Path) -> Option<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR, Win32::Storage::FileSystem::GetVolumePathNameW};
    // The caller has already resolved junctions. A drive letter alone
    // is not a physical disk identity.
    let input: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut mount = vec![0u16; 32768];
    // SAFETY: input is NUL terminated and both buffers outlive this call.
    unsafe { GetVolumePathNameW(PCWSTR(input.as_ptr()), &mut mount) }.ok()?;
    let end = mount.iter().position(|&c| c == 0)?;
    mount.truncate(end + 1);
    Some(mount)
}

#[cfg(windows)]
fn identify_volume(mount: &[u16]) -> Option<Device> {
    use std::{
        fs::OpenOptions,
        mem::size_of,
        os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
        ptr,
    };
    use windows::{
        core::PCWSTR,
        Win32::{
            Foundation::HANDLE,
            Storage::FileSystem::{
                GetVolumeNameForVolumeMountPointW, IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS,
            },
            System::{Ioctl::*, IO::DeviceIoControl},
        },
    };

    fn query<T: Default>(
        file: &std::fs::File,
        code: u32,
        property: Option<&STORAGE_PROPERTY_QUERY>,
    ) -> Option<T> {
        let mut result = T::default();
        let mut returned = 0;
        let (input, size) = property.map_or((None, 0), |q| {
            (
                Some(ptr::from_ref(q).cast()),
                size_of::<STORAGE_PROPERTY_QUERY>() as u32,
            )
        });
        let output_size = size_of::<T>() as u32;
        // SAFETY: the two callers pass the matching SDK structure for each
        // fixed IOCTL. The file and initialized buffers live through the
        // synchronous call, and the output size is exactly the buffer size.
        unsafe {
            DeviceIoControl(
                HANDLE(file.as_raw_handle()),
                code,
                input,
                size,
                Some(ptr::from_mut(&mut result).cast()),
                output_size,
                Some(&mut returned),
                None,
            )
        }
        .ok()?;
        (returned == output_size).then_some(result)
    }

    let mut guid = [0u16; 128];
    // SAFETY: volume_mount retains the terminating NUL. The output is a
    // writable slice and its length is passed by the binding.
    unsafe { GetVolumeNameForVolumeMountPointW(PCWSTR(mount.as_ptr()), &mut guid) }.ok()?;
    let end = guid.iter().position(|&c| c == 0)?;
    let volume = String::from_utf16(&guid[..end]).ok()?;
    let volume = volume.strip_suffix('\\')?;
    if !volume.starts_with(r"\\?\Volume{") || !volume.ends_with('}') {
        return None;
    }
    // Open for metadata queries only, with no read/write access requested.
    let file = OpenOptions::new()
        .access_mode(0)
        .share_mode(7)
        .open(volume)
        .ok()?;
    let extents: VOLUME_DISK_EXTENTS = query(&file, IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS, None)?;
    // Multi-extent / unsupported / remote volumes share the conservative
    // lane, including when the initial query needs a larger buffer.
    if extents.NumberOfDiskExtents != 1 {
        return None;
    }
    let number = extents.Extents[0].DiskNumber;
    let property = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceSeekPenaltyProperty,
        QueryType: PropertyStandardQuery,
        ..Default::default()
    };
    let seek: Option<DEVICE_SEEK_PENALTY_DESCRIPTOR> =
        query(&file, IOCTL_STORAGE_QUERY_PROPERTY, Some(&property));
    let fast = seek.is_some_and(|d| {
        d.Size as usize >= size_of::<DEVICE_SEEK_PENALTY_DESCRIPTOR>() && !d.IncursSeekPenalty
    });
    Some(Device {
        number: Some(number),
        fast,
    })
}
