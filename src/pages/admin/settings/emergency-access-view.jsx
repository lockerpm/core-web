import React, { useEffect, useState, useMemo } from "react";
import { useSelector } from 'react-redux';
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

import itemsComponents from "../../../components/items";
import commonComponents from "../../../components/common";
import securityEAViewComponents from "./components/security/emergency-access-view";

import { CipherData } from "../../../core-js/src/models/data";
import { CipherMapper } from "../../../core-js/src/constants";
import { SymmetricCryptoKey, EncString, Cipher } from "../../../core-js/src/models/domain";
import { AsymmetricKeyType } from "../../../core-js/src/enums/asymmetricKeyType";

import emergencyAccessServices from "../../../services/emergency-access";

import global from "../../../config/global";
import common from "../../../utils/common";

const EmergencyAccessView = (props) => {
  const { Pagination } = itemsComponents;
  const { PageHeader } = commonComponents;
  const { Filter, TableData, ListData, ViewItem } = securityEAViewComponents;
  const { } = props;
  const { t } = useTranslation();
  const location = useLocation();

  const currentPage = common.getRouterByLocation(location);
  const isMobile = useSelector((state) => state.system.isMobile);

  const [loading, setLoading] = useState(false);
  const [allCiphers, setAllCiphers] = useState([]);
  const [listGranted, setListGranted] = useState([]);
  const [viewVisible, setViewVisible] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);

  const [params, setParams] = useState({
    page: 1,
    size: global.constants.PAGE_SIZE,
    orderField: 'name',
    orderDirection: 'asc',
    searchText: '',
  });
  
  useEffect(() => {
    fetchGranted();
    if (currentPage.params?.contact_id) {
      fetchData();
    }
  }, [currentPage.params?.contact_id])

  const grantedEmergencyAccess = useMemo(() => {
    return listGranted.find((g) => g.id == currentPage.params?.contact_id)
  }, [currentPage.params?.contact_id])
  const filteredData = useMemo(() => {
    return common.paginationAndSortData(
      allCiphers,
      params,
      params.orderField,
      params.orderDirection,
      [
        (f) => params.searchText ? f.name?.toLowerCase().includes(params.searchText.toLowerCase() || '') : true
      ]
    )
  }, [allCiphers, JSON.stringify(params)])

  useEffect(() => {
    setParams({
      ...params,
      page: 1,
      size: global.constants.PAGE_SIZE
    })
  }, [isMobile])

  const fetchGranted = async () => {
    await emergencyAccessServices.list_granted().then(res => {
      setListGranted(res)
    }).catch(() => {
      setListGranted([])
    })
  }

  const fetchData = async () => {
    setLoading(true)
    const contactId = currentPage.params?.contact_id
    const viewData = await emergencyAccessServices.view(contactId);
    const ciphers = await getAllCiphers(viewData)
    setAllCiphers(ciphers)
    setLoading(false)
  }

  const getAllCiphers = async (response) => {
    const allowedCipherTypes = Object.values(CipherMapper)
      .filter(i => !i.hideFromCipherList && !i.noCreate)
      .map(i => i.type)
    // Get enc key
    let encKey = null
    // RSA or post-quantum, depending on which of our keys the grantor wrapped it to.
    const keyBuffer = await global.jsCore.cryptoService.decryptWithPrivateKey(response.key_encrypted)
    encKey = new SymmetricCryptoKey(keyBuffer)

    // Decrypt orgs with the grantor's private keys: an org key may be wrapped to either one.
    const orgMap = {}
    try {
      const decryptGrantorKey = (encPrivateKey) => encPrivateKey
        ? global.jsCore.cryptoService.decryptToBytes(new EncString(encPrivateKey), encKey)
        : null
      const grantorPrivateKeys = {
        [AsymmetricKeyType.Rsa2048]: await decryptGrantorKey(response.private_key),
        [AsymmetricKeyType.MlKem768P384]: await decryptGrantorKey(response.pq_private_key)
      }
      const promises = []
      const _getOrgKey = async (id, key) => {
        const decKeyBuffer = await global.jsCore.cryptoService.decryptWithPrivateKey(
          key,
          grantorPrivateKeys
        )
        orgMap[id] = new SymmetricCryptoKey(decKeyBuffer)
      }
      response.organizations.forEach(org => {
        promises.push(_getOrgKey(org.id, org.key))
      })
      await Promise.allSettled(promises)
    } catch (error) {
      //
    }
    // Decrypt ciphers
    const decCiphers = []

    try {
      const ciphers = response.ciphers.filter(cipher =>
        allowedCipherTypes.includes(cipher.type)
      )
      const promises = []
      const _decryptCipher = async cipherResponse => {
        const cipherData = new CipherData(cipherResponse)
        const cipher = new Cipher(cipherData)
        const decCipher = await cipher.decrypt(
          orgMap[cipherResponse.organization_id] || encKey
        )
        decCiphers.push(decCipher)
      }
      ciphers.forEach(cipherResponse => {
        promises.push(_decryptCipher(cipherResponse))
      })
      await Promise.allSettled(promises)
    } catch (error) {
      //
    }

    // Done, process new types and sort
    const res = decCiphers.map(item => {
      const i = common.parseNotesOfNewTypes(item)
      return i
    })
    // res.sort(global.jsCore.cipherService.getLocaleSortingFunction())
    return res
  }

  const handleChangePage = (page, size) => {
    setParams({
      ...params,
      page,
      size
    })
  };

  const handleViewItem = (item = null) => {
    setSelectedItem(item);
    setViewVisible(true);
  }

  return (
    <div className=" layout-content">
      <PageHeader
        title={t('emergency_access_view.title')}
        total={filteredData.total}
        description={t('emergency_access_view.description', { owner: grantedEmergencyAccess?.full_name })}
        actions={[]}
      />
      {
        allCiphers.length > 0 && <Filter
          className={'mt-2'}
          params={params}
          loading={loading}
          setParams={(v) => setParams({ ...v, page: 1 })}
        />
      }
      {
        isMobile ? <ListData
          className="mt-2"
          loading={loading}
          data={filteredData.result}
          params={params}
          allCiphers={allCiphers}
          onReview={handleViewItem}
        /> : <TableData
          className="mt-4"
          loading={loading}
          data={filteredData.result}
          params={params}
          allCiphers={allCiphers}
          onReview={handleViewItem}
        />
      }
      {
        filteredData.total > global.constants.PAGE_SIZE && !isMobile && <Pagination
          params={params}
          total={filteredData.total}
          onChange={handleChangePage}
        />
      }
      <ViewItem
        visible={viewVisible}
        item={selectedItem}
        onClose={() => {
          setViewVisible(false);
          setSelectedItem(null);
        }}
      />
    </div>
  );
}

export default EmergencyAccessView;