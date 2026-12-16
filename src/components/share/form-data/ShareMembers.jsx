import React, { useMemo, useState, useEffect } from 'react';
import { useSelector  } from 'react-redux';
import { useTranslation } from "react-i18next";

import {
  Form,
  Select,
  Avatar,
  List,
  Tag,
  Button,
  Switch
} from '@lockerpm/design';

import {
  UserOutlined,
  GroupOutlined,
  CloseOutlined
} from '@ant-design/icons';

import NoPqKeyChoice from '../../post-quantum/NoPqKeyChoice';

import enterpriseServices from '../../../services/enterprise';
import sharingServices from '../../../services/sharing';

import global from '../../../config/global';
import common from '../../../utils/common';
import pq from '../../../utils/common/pq';
import { CipherType } from '../../../core-js/src/enums';

function ShareMembers(props) {
  const {
    orgKey = null,
    menuType = null,
    menuTypes = {},
    cipherOrFolder = null,
    currentMembers = [],
    currentGroups = [],
    newMembers = [],
    newGroups = [],
    shareMembersGroups = [],
    setCurrentMembers = () => {},
    setCurrentGroups = () => {},
    setNewMembers = () => {},
    setNewGroups = () => {},
    stopSharing = () => {}
  } = props
  const { t } = useTranslation()

  const teams = useSelector((state) => state.enterprise.teams);
  const userInfo = useSelector((state) => state.auth.userInfo);

  const [memberGroupSearchText, setMemberGroupSearchText] = useState('')
  const [searching, setSearching] = useState(false)
  const [callingAPI, setCallingAPI] = useState(false)

  const [members, setMembers] = useState([])
  const [groups, setGroups] = useState([])

  useEffect(() => {
    setTimeout(() => {
      if (memberGroupSearchText) {
        searchMembersGroups();
      }
    }, 300);
  }, [memberGroupSearchText])

  const ItemAvatar = (props) => {
    const { item, size = 20 } = props
    return <div>
      {
        item.avatar && <Avatar size={size} src={item.avatar}/>
      }
      {
        !item.avatar && item.type !== 'group' && <UserOutlined style={{ fontSize: size }}/>
      }
      {
        !item.avatar && item.type === 'group' && <GroupOutlined style={{ fontSize: size }}/>
      }
    </div>
  }

  const membersGroups = useMemo(() => {
    let options = [
      ...members,
      ...groups
    ]
    if (!options.length && global.patterns.EMAIL.test(memberGroupSearchText)) {
      options = [
        {
          email: memberGroupSearchText,
          full_name: memberGroupSearchText,
        }
      ]
    }
    return options
  }, [members, groups, memberGroupSearchText])

  const memberGroupOptions = useMemo(() => {
    return membersGroups.map((d) => ({
      label: <div
        className='flex items-center'
      >
        <ItemAvatar item={d}/>
        <p className='ml-2'>{d.full_name || d.name}</p>
      </div>,
      value: d.email || d.id,
      disabled: !!shareMembersGroups.find((item) => d.id === item.id || d.email === item.username)
    }))
    
  }, [membersGroups, shareMembersGroups])

  const searchMembersGroups = async () => {
    setSearching(true)
    if (teams.length > 0) {
      const result = await enterpriseServices.list_groups_members(
        teams[0]?.id,
        { query: memberGroupSearchText }
      );
      setMembers(result.members.filter(m => m.email !== userInfo.email))
      if (menuTypes.CIPHERS === menuType) {
        setGroups(result.groups.map(g => ({ ...g, type: 'group' })))
      } else {
        setGroups([])
      }
    }
    setSearching(false)
  }

  const handleAddMemberGroup = async (v) => {
    const item = membersGroups.find((d) => d.id === v || d.email === v)
    try {
      if (item.type === 'group') {
        await addGroup(item)
      } else {
        await addMember(item)
      }
    } catch (error) {
      global.pushError(error)
    }
  }

  const addGroup = async (group) => {
    const result = await enterpriseServices.list_user_group_members(group.id)
    const groupMembers = await Promise.all(
      result.members
        .filter(m => !!m.email)
        .map(async m => {
          const key = await common.clientGenerateMemberKey(m, orgKey)
          return {
            username: m.email,
            key
          }
        }
      )
    )
    setNewGroups([ ...newGroups, {
      id: group.id,
      name: group.name,
      role: global.constants.PERMISSION_ROLE.MEMBER,
      type: 'group',
      isNew: true,
      hide_passwords: false,
      members: groupMembers
    }])
  }

  const addMember = async (member) => {
    const result = await Promise.all(
      [member]
        .filter(m => !!m.email)
        .map(async m => {
          const response = await sharingServices.get_public_key({ email: m.email })
          const key = await common.clientGenerateMemberKey(response, orgKey)
          return {
            id: null,
            username: m.email,
            key,
            status: global.constants.STATUS.PENDING,
            role: global.constants.PERMISSION_ROLE.MEMBER,
            avatar: m.avatar,
            isNew: true,
            hide_passwords: false,
          }
        }
      )
    )
    setNewMembers([ ...newMembers, ...result])
  }

  const handleChangePermission = async (item, value, hidePassword) => {
    if (item.id && !item.isNew && cipherOrFolder) {
      if (item.type === 'group') {
        await sharingServices.update_sharing_group(cipherOrFolder.organizationId, item.id, { role: value, hide_passwords: hidePassword })
      } else {
        await sharingServices.update_sharing_member(cipherOrFolder.organizationId, item.id, { role: value, hide_passwords: hidePassword })
      }
      await common.getMyShares();
    }
    if (item.type === 'group') {
      if (item.isNew) {
        setNewGroups(newGroups.map((g) => ({
          ...g,
          role: item.id === g.id ? value : g.role,
          hide_passwords: item.id === g.id ? hidePassword : g.hide_passwords,
        })))
      } else {
        setCurrentGroups(currentGroups.map((g) => ({
          ...g,
          role: item.id === g.id ? value : g.role,
          hide_passwords: item.id === g.id ? hidePassword : g.hide_passwords,
        })))
      }
    } else {
      if (item.isNew) {
        setNewMembers(newMembers.map((m) => ({
          ...m,
          role: item.username === m.username ? value : m.role,
          hide_passwords: item.username === m.username ? hidePassword : m.hide_passwords,
        })))
      } else {
        setCurrentMembers(currentMembers.map((m) => ({
          ...m,
          role: item.username === m.username ? value : m.role,
          hide_passwords: item.username === m.username ? hidePassword : m.hide_passwords,
        })))
      }
    }
  }

  const handleStopSharing = async (item) => {
    if (item.type === 'group') {
      if (item.isNew) {
        setNewGroups(newGroups.filter((g) => g.id !== item.id))
      } else {
        await stopSharing(item);
        setCurrentGroups(currentGroups.filter((g) => g.id !== item.id))
      }
    } else {
      if (item.isNew) {
        setNewMembers(newMembers.filter((m) => m.username !== item.username))
      } else {
        await stopSharing(item);
        setCurrentMembers(currentMembers.filter((m) => m.username !== item.username))
      }
    }
  }

  // Post-quantum phase 4: a member without a PQ key would get an RSA copy.
  // "Don't share" keeps them pending; "clone" shares a copy with them and removes them here.
  // Returns true when the member should be confirmed now.
  const resolveConfirmChoice = async (item, response) => {
    if (response?.pq_public_key || !response?.public_key || !(await pq.isPqWarningEnabled())) {
      return true
    }
    const choice = await NoPqKeyChoice.ask({
      t,
      emails: [item.email],
      mode: NoPqKeyChoice.MODES.CONFIRM
    })
    if (choice === pq.NO_PQ_CHOICES.RSA) {
      return true
    }
    if (choice === pq.NO_PQ_CHOICES.CLONE) {
      await pq.cloneShareAndShare(cipherOrFolder.organizationId, [{ email: item.email, member: item }])
      global.pushSuccess(t('post_quantum.no_pq_key.clone_shared'))
      await handleStopSharing(item)
    }
    return false
  }

  const handleConfirmMember = async (item) => {
    setCallingAPI(true)
    let key = null
    try {
      const response = await sharingServices.get_public_key({ email: item.email })
      if (!(await resolveConfirmChoice(item, response))) {
        setCallingAPI(false)
        return
      }
      key = await common.clientGenerateMemberKey(response, orgKey)
    } catch (error) {
      global.pushError(error)
      setCallingAPI(false)
      return
    }
    sharingServices.add_sharing_member(cipherOrFolder.organizationId, item.id, { key }).then(() => {
      global.pushSuccess(t('notification.success.sharing.confirm_member_success'))
      if (item.isNew) {
        setNewMembers(newMembers.map((m) => ({
          ...m,
          status: item.username === m.username ? global.constants.STATUS.CONFIRMED : m.status
        })))
      } else {
        setCurrentMembers(currentMembers.map((m) => ({
          ...m,
          status: item.username === m.username ? global.constants.STATUS.CONFIRMED : m.status
        })))
      }
    }).catch((error) => {
      global.pushError(error)
    })
    setCallingAPI(false)
  }

  return (
    <div>
      <Form.Item
        className='mb-2'
        label={
          <div>
            <p className='font-semibold'>
              { menuType === menuTypes.CIPHERS ? t('shares.new_share.personal_email_or_group') : t('shares.new_share.personal_email')}
            </p>
            <span className='text-xs'>
              { menuType === menuTypes.CIPHERS ? t('shares.new_share.search_email_or_group_note') : t('shares.new_share.personal_email_note')}
            </span>
          </div>
        }
      >
        <Select
          placeholder={ menuType === menuTypes.CIPHERS ? t('shares.new_share.personal_email_or_group_placeholder') :  t('shares.new_share.personal_email_placeholder')}
          value={null}
          filterOption={false}
          showSearch={true}
          loading={searching}
          options={memberGroupOptions}
          onSearch={(v) => setMemberGroupSearchText(v)}
          onChange={(v) => handleAddMemberGroup(v)}
        />
      </Form.Item>
      {
        shareMembersGroups.length > 0 && <List
          itemLayout="horizontal"
          dataSource={shareMembersGroups}
          className='share-members'
          header={
            <div className='flex items-center justify-between font-semibold'>
              <div className='w-[40px]'></div>
              <div className='flex-1'>
                {t('common.email')}
              </div>
              <div className='flex items-center'>
                <div className='w-[108px] px-1 flex justify-start'>
                  {t('shares.share_type')}
                </div>
                <div className='w-[88px] px-1 flex justify-start'>
                  {t('common.status')}
                </div>
              </div>
              <div className='w-[28px]'></div>
            </div>
          }
          renderItem={(item) => (
            <List.Item
              actions={[
                <span
                  className='cursor-pointer text-danger'
                  onClick={() => handleStopSharing(item)}
                >
                  <CloseOutlined />
                </span>
              ]}
            >
              <List.Item.Meta
                avatar={<ItemAvatar item={item} size={24}/>}
                description={null}
                title={
                  <div className='flex items-center justify-between'>
                    <div
                      className='text-limited flex-1'
                      title={item.username || item.name}
                    >
                      {item.username || item.name}
                    </div>
                    <div className='flex flex-col gap-2'>
                      <div className='flex items-center'>
                        <div className='w-[108px] px-1 flex justify-start'>
                          <Select
                            size='small'
                            value={item.role}
                            className='w-full'
                            options={global.constants.SHARE_PERMISSIONS.map((p) => ({ value: p.role, label: t(p.label) }))}
                            onChange={(v) => handleChangePermission(item, v, false)}
                          />
                        </div>
                        <div style={{ width: 88 }} className='w-[88px] px-1 flex justify-start'>
                          {
                            (() => {
                              if (item.status === global.constants.STATUS.ACCEPTED) {
                                return <Button
                                  size="small"
                                  type="primary"
                                  disabled={callingAPI}
                                  onClick={() => handleConfirmMember(item)}
                                >
                                  {t('button.confirm')}
                                </Button>
                              }
                              const status = item.status ? common.getStatus(item.status) : null
                              if (status) {
                                return <Tag color={status.color} className='mr-0'>{t(status?.label)}</Tag>
                              }
                            })()
                          }
                        </div>
                      </div>
                      {
                        item.role === global.constants.PERMISSION_ROLE.MEMBER && (cipherOrFolder?.type === CipherType.Login || menuType === menuTypes.FOLDERS) && <div className='flex items-center gap-2 px-1'>
                          <span className='text-xs font-semibold'>
                            {t('shares.new_share.hide_password')}:
                          </span>
                          <Switch
                            size='small'
                            checked={item.hide_passwords}
                            onChange={(v) => handleChangePermission(item, item.role, v)}
                          />
                        </div>
                      }
                    </div>
                  </div>
                }
              />
            </List.Item>
          )}
        />
      }
    </div>
  );
}

export default ShareMembers;
